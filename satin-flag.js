// @ts-check
/**
 * satin-flag.js — whether a page wears the Satin design: every app page, the menu and pop-ups they share, the sign-in
 * screens and the guides. Staff never meet the word "Satin".
 *
 * Owns: the one answer every page asks before it dresses itself, and the test-only way to the previous design.
 *
 * EVERY DEVICE, ALWAYS (owner, 13 December 2026: "The new design is reliable", and Part 2.0 of docs/SATIN_ONLY_PLAN.md).
 * It began as a trial switch in Settings (7 Dec), was on by default from v28.77 with the switch kept so the previous
 * design could be had back, and the switch is now gone. A device that had turned it off still holds the key
 * `myb_satin_calendar` = '0'; nothing reads it, and nothing deletes it either, so reverting this release gives that
 * device its own choice back (SATIN_ONLY_PLAN.md → the settling window). Satin changes how a page LOOKS, never what it
 * shows or who may see it (CALENDAR_DATA.md is untouched).
 *
 * THE PREVIOUS DESIGN IS STILL IN THE CODE, under Satin, until each page's own move takes it out, and most of the
 * browser suite was written for it. So the suite alone can still ask for it: e2e/fixtures.js defines
 * `window.__E2E_LEGACY_DESIGN` (true unless the test asked for Satin), and only that can turn Satin off. It is a global
 * of its own, not a field of `window.__E2E`, because 82 tests replace that object outright and would wipe the flag.
 * satin-early.js asks the same question in its own words (test/satin-early.test.mjs holds the two equal). It goes in
 * Part 3, with this file.
 */

/**
 * Has the browser suite asked for the previous design? Never true on a real device: only e2e/fixtures.js defines it.
 * @returns {boolean}
 */
export function legacyForTests() {
    return Reflect.get(globalThis, '__E2E_LEGACY_DESIGN') === true;
}

/**
 * Should a page wear Satin? Yes, on every device, signed in or at the sign-in screen; no only where the browser suite
 * asked for the previous design.
 * @returns {boolean}
 */
export function satinWanted() {
    return !legacyForTests();
}

/**
 * Run a starter once the document is parsed (satin-boot.js and satin-boot-calendar.js, each added by satin-early.js
 * before the body exists), and NOT on a page that is being left before it had a body: on a computer at the Pages
 * mirror, mirror-gate.js sends the page to moved.html straight after satin-early.js has added the starter, and the
 * abandoned document still reports a change of state, with no body to dress. Dressing it threw, a console error on
 * every such visit (the live check, 11 Dec 2026). Nothing is lost by skipping it: the page is going, and on any page
 * that stays the app's own call still starts Satin. A starter that throws is reported and left to that call.
 * @param {Pick<Document, 'readyState' | 'body' | 'addEventListener'>} doc
 * @param {() => void} start
 */
export function startWhenParsed(doc, start) {
    const run = () => {
        if (!doc.body) return;
        try { start(); } catch (err) { console.error('[satin] could not start early:', err); }
    };
    if (doc.readyState === 'loading') doc.addEventListener('readystatechange', run, { once: true });
    else run();
}

/**
 * Is this a Windows computer? Its own emoji (Segoe UI Emoji) are flat outlines beside the rounded, shaded ones every
 * phone draws, so the new design brings its own set there (design/satin/shared/emoji.css). Asked of the browser's own platform
 * where it says one, else of its user-agent string — both name Windows plainly; nothing else does.
 * @param {{ userAgent?: string, userAgentData?: { platform?: string } }} [nav]
 * @returns {boolean}
 */
export function isWindows(nav = globalThis.navigator) {
    const platform = nav?.userAgentData?.platform;
    return platform ? platform === 'Windows' : /Windows/.test(nav?.userAgent ?? '');
}

/**
 * Draw the app's emoji in Noto Color Emoji on Windows (owner, 9 Dec 2026: "on Windows the default looks very poor").
 * The class puts the family in front of the system's; the font files download only for an emoji a page draws.
 * @param {Document} [doc]
 * @param {Parameters<typeof isWindows>[0]} [nav]
 * @param {(nav: any) => void} [warm] what fetches the set for offline (warmEmojiFont; a test passes a recorder)
 */
export function emojiOnWindows(doc = document, nav = globalThis.navigator, warm = warmEmojiFont) {
    if (!isWindows(nav)) return;
    doc.documentElement.classList.add('sp-win');
    warm(nav);
}

/** How many pieces the Noto set is cut into (fonts/noto-emoji/noto-emoji-0…9.woff2) — one per @font-face in
 * design/satin/shared/emoji.css; satin-flag.test.mjs holds the two equal. */
export const NOTO_EMOJI_SUBSETS = 10;

/**
 * The Noto set's ADDRESSES, every piece, resolved against this module (the Pages mirror serves under /roster-app/).
 * @returns {string[]}
 */
export function notoEmojiUrls() {
    return Array.from({ length: NOTO_EMOJI_SUBSETS }, (_, i) => new URL(`./fonts/noto-emoji/noto-emoji-${i}.woff2`, import.meta.url).href);
}

/**
 * Fetch every piece of the Noto set once the page is idle, so it works OFFLINE (owner, 10 Dec 2026: "work offline").
 * The browser fetches a piece only when a page draws one of ITS emoji, and the service worker keeps a font only once
 * something has asked for it — so without this, a Windows computer that went offline drew any emoji it had not yet met
 * in Segoe, the look the set exists to replace. Asking for each piece puts it in the service worker's cache-first font
 * cache; on a later load the same requests are answered from that cache, without the network.
 *
 * Windows only, by the caller: a phone draws its own emoji and never downloads these 208 KB. Skipped where the browser
 * says it is offline (there is nothing to fetch) or the person asked to save data. Best-effort: a failure is the same
 * as not warming, and the system's emoji are still the fallback in the @font-face stack.
 * @param {{ onLine?: boolean, connection?: { saveData?: boolean } }} [nav]
 * @param {(cb: () => void) => void} [whenIdle]
 * @param {(url: string) => Promise<unknown>} [get]
 */
export function warmEmojiFont(nav = globalThis.navigator, whenIdle = idle, get = url => fetch(url)) {
    if (nav?.onLine === false || nav?.connection?.saveData) return;
    // Each piece is READ THROUGH, not only asked for: a response whose body is never read stays open, so the page never
    // reached "nothing loading" (the visual tests' settle waited 30s on Settings, 13 Dec 2026), and a half-read font
    // need not be kept by the HTTP cache. 208 KB, once, on Windows only.
    whenIdle(() => { for (const url of notoEmojiUrls()) get(url).then(r => /** @type {Response|undefined} */ (r)?.arrayBuffer?.()).catch(() => {}); });
}

/** After the page has settled: requestIdleCallback where there is one (Safari has none), else a few seconds. @param {() => void} cb */
function idle(cb) {
    if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(cb, { timeout: 8000 });
    else setTimeout(cb, 4000);
}

/**
 * TRANSITIONAL: the splash waits only because Satin is dressed over today's Calendar; it goes when Satin is its only
 * design (owner, 10 Dec 2026).
 * Run `fn` once the new design has dressed the page — at once where it is not worn, or already dressed; at most `maxMs`
 * later however it goes, so nothing waits on the design for good.
 *
 * THE CALENDAR'S SPLASH WAITS FOR IT (the speed audit, 10 Dec 2026). On a return visit every file comes from the
 * phone's cache at once, and the Calendar's own module graph holds the main thread until ~1.25s on a phone-speed CPU:
 * Satin's dress, though downloaded by 0.13s, could not run until then, and the month the page had already drawn
 * jumped as it was dressed (a layout shift of 0.48 on every return). The Satin splash is already up from the first
 * frame (satin-early.js), so it now stays up until the dress is on — a tenth to three tenths of a second more of the
 * splash, and the month appears once, where it will stay. `satin-early` on <html> says the design is worn; the
 * dress marks <body> with `data-satin-page` as it starts, and dresses in that same task (satin-dress-calendar.js), so the
 * mark's arrival means the dress is done.
 * @param {() => void} fn
 * @param {{ doc?: Document, maxMs?: number }} [o]
 */
export function afterSatinDressed(fn, { doc = document, maxMs = 3000 } = {}) {
    const body = doc.body;
    if (!body || !doc.documentElement.classList.contains('satin-early') || body.dataset.satinPage) { fn(); return; }
    let done = false;
    const go = () => {
        if (done) return;
        done = true;
        seen.disconnect();
        clearTimeout(timer);
        fn();
    };
    const seen = new MutationObserver(() => { if (body.dataset.satinPage) go(); });
    seen.observe(body, { attributes: true, attributeFilter: ['data-satin-page'] });
    const timer = setTimeout(go, maxMs);
}

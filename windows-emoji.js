// @ts-check
/**
 * windows-emoji.js — the app's own emoji on a Windows computer (owner, 9 Dec 2026: "on Windows the default looks very
 * poor"). Every app page (satin-common.js → railWhenWide) and every guide (guide-print.js) asks it once at start-up.
 *
 * Owns: whether this is a Windows computer, the `html.sp-win` class that puts Noto Color Emoji in front of the system's
 * (the end of shared-cards.css; guide-shell.css for the guides), and fetching the whole set for offline.
 *
 * ITS OWN MODULE SINCE 16 Dec 2026, the first step of docs/SATIN_ONLY_PLAN.md Part 3. It lived in satin-flag.js, which
 * Part 3 deletes with the rest of the Satin machinery; the guides import nothing else of it, so deleting the flag first
 * would have broken every guide. Nothing here asks whether a page wears Satin: Windows' emoji are a question of the
 * platform, whatever the design.
 */

/**
 * Is this a Windows computer? Its own emoji (Segoe UI Emoji) are flat outlines beside the rounded, shaded ones every
 * phone draws, so the new design brings its own set there (the end of shared-cards.css). Asked of the browser's own platform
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
 * the end of shared-cards.css; windows-emoji.test.mjs holds the two equal. */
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
 * in Segoe, the look the set exists to replace. Asking for each piece puts it in THIS release's cache, through the
 * service worker's cache-first branch; on a later load the same requests are answered from there, without the network.
 * The pieces are not precached, so the next release's cache starts without them and its first online Windows load
 * fetches them again.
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

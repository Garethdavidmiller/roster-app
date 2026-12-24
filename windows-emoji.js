// @ts-check
/**
 * windows-emoji.js — the app's own emoji on a Windows computer (owner decision: "on Windows the default looks very
 * poor"). Every app page (page-shell.js → railWhenWide) and every guide (guide-print.js) asks it once at start-up. Its
 * own module because the guides need this and nothing else page-shell.js does.
 *
 * Owns: whether this is a Windows computer, the `html.sp-win` class that puts Noto Color Emoji in front of the system's
 * (the end of shared-cards.css; guide-shell.css for the guides), and fetching the whole set for offline.
 */

/**
 * Is this a Windows computer? Its own emoji (Segoe UI Emoji) are flat outlines beside the shaded ones every phone
 * draws. Asked of the browser's own platform where it says one, else of its user-agent string.
 * @param {{ userAgent?: string, userAgentData?: { platform?: string } }} [nav]
 * @returns {boolean}
 */
export function isWindows(nav = globalThis.navigator) {
    const platform = nav?.userAgentData?.platform;
    return platform ? platform === 'Windows' : /Windows/.test(nav?.userAgent ?? '');
}

/**
 * Draw the app's emoji in Noto Color Emoji on Windows. The font files download only for an emoji a page draws.
 * @param {Document} [doc]
 * @param {Parameters<typeof isWindows>[0]} [nav]
 * @param {(nav: any) => void} [warm] what fetches the set for offline (a test passes a recorder)
 */
export function emojiOnWindows(doc = document, nav = globalThis.navigator, warm = warmEmojiFont) {
    if (!isWindows(nav)) return;
    doc.documentElement.classList.add('sp-win');
    warm(nav);
}

/** How many pieces the Noto set is cut into: one per @font-face in shared-cards.css (windows-emoji.test.mjs). */
export const NOTO_EMOJI_SUBSETS = 10;

/**
 * Every piece's address, resolved against this module (the Pages mirror serves under /roster-app/).
 * @returns {string[]}
 */
export function notoEmojiUrls() {
    return Array.from({ length: NOTO_EMOJI_SUBSETS }, (_, i) => new URL(`./fonts/noto-emoji/noto-emoji-${i}.woff2`, import.meta.url).href);
}

/**
 * Fetch every piece of the Noto set once the page is idle, so it works OFFLINE (owner decision). The service worker
 * keeps a font only once something has asked for it, so without this a Windows computer that went offline drew any
 * emoji it had not yet met in Segoe. Asking for each piece puts it in THIS release's cache; the pieces are not
 * precached, so the next release's first online Windows load fetches them again.
 *
 * Windows only, by the caller: a phone never downloads these 208 KB. Skipped offline, or where the person asked to save
 * data. Best-effort: the system's emoji are still the fallback in the @font-face stack.
 * @param {{ onLine?: boolean, connection?: { saveData?: boolean } }} [nav]
 * @param {(cb: () => void) => void} [whenIdle]
 * @param {(url: string) => Promise<unknown>} [get]
 */
export function warmEmojiFont(nav = globalThis.navigator, whenIdle = idle, get = url => fetch(url)) {
    if (nav?.onLine === false || nav?.connection?.saveData) return;
    // READ THROUGH, not only asked for: a response whose body is never read stays open, so the page never reaches
    // "nothing loading", and the HTTP cache need not keep a half-read font.
    whenIdle(() => { for (const url of notoEmojiUrls()) get(url).then(r => /** @type {Response|undefined} */ (r)?.arrayBuffer?.()).catch(() => {}); });
}

/** After the page has settled: Safari has no requestIdleCallback. @param {() => void} cb */
function idle(cb) {
    if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(cb, { timeout: 8000 });
    else setTimeout(cb, 4000);
}

// @ts-check
/**
 * display-mode.js — what the app is running in: an installed home-screen app (`isStandalone`), an iPhone or iPad
 * (`isIOS`), a tab it can be installed from (`canInstall`). The ONE copy of each platform test.
 *
 * No imports, nothing at load. Each answer is read at the CALL, never cached: a page can be added to the home screen
 * while open. Neither ever throws; a platform that cannot answer reads as a browser tab, not on iOS.
 *
 * Not answered here: whether this is a phone or tablet (`(pointer: coarse)`, asked by session.js and
 * install-prompt.js). An app installed on a COMPUTER is standalone too, so the two questions are not one.
 */

/** `window` where one is defined, else the global object (a unit test may stub either). */
const win = () => /** @type {any} */ (globalThis).window ?? globalThis;

/**
 * True when running as an installed Home Screen app: the standalone display mode, or iOS's own `navigator.standalone`,
 * which older iOS sets where the media query does not answer.
 * @returns {boolean}
 */
export function isStandalone() {
    try {
        const w = win();
        return w.matchMedia?.('(display-mode: standalone)')?.matches === true
            || (w.navigator ?? /** @type {any} */ (globalThis).navigator)?.standalone === true;
    } catch { return false; }
}

/**
 * True on iOS or iPadOS — including an iPad that reports itself as a Mac, caught by its touch points.
 * @returns {boolean}
 */
export function isIOS() {
    try {
        const nav = /** @type {any} */ (globalThis).navigator ?? win().navigator;
        if (!nav) return false;
        const ua = String(nav.userAgent ?? '');
        return /iPad|iPhone|iPod/.test(ua)
            || ((nav.platform === 'MacIntel' || /Macintosh/.test(ua)) && nav.maxTouchPoints > 1);
    } catch { return false; }
}

/**
 * True where Settings can have an install to offer: a tab on an iPhone, which says the taps, or in a browser that hands
 * pages its own offer. Elsewhere (Firefox, Safari on a Mac) there is no card to send anybody to.
 * @returns {boolean}
 */
export function canInstall() {
    try { return !isStandalone() && (isIOS() || 'onbeforeinstallprompt' in win()); } catch { return false; }
}

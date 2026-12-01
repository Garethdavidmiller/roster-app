// @ts-check
/**
 * display-mode.js — what the app is running in: an installed home-screen app (`isStandalone`) and an
 * iPhone or iPad (`isIOS`). ONE copy of each platform test: eight modules kept their own, and every
 * copy of a platform test is one more chance for one of them to be the one that is wrong.
 *
 * PURE of the app — no imports, nothing at load — so every page's start-up, the error and usage
 * reporters and a unit test can all ask it. Each answer is read at the CALL, never cached: a test
 * stubs the globals per case, and a page can be added to the home screen while open. Neither ever
 * throws; a platform that cannot answer reads as a browser tab, not on iOS.
 *
 * Who asks what it does NOT answer: whether this is a phone or tablet (`(pointer: coarse)`) stays with
 * the caller that needs it — session.js's renewal and install-prompt.js — because an app installed on
 * a COMPUTER is standalone too, and the two questions are not one.
 */

/** `window` where one is defined, else the global object (a unit test may stub either). */
const win = () => /** @type {any} */ (globalThis).window ?? globalThis;

/**
 * True when running as an installed Home Screen app: the standalone display mode, or iOS's own flag
 * (`navigator.standalone`, which older iOS sets where the media query does not answer).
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

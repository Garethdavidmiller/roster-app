// @ts-check
/**
 * pdf-viewer-core.js — the rules behind the in-app PDF viewer (pdf-viewer.js), as pure functions: how big a page is
 * drawn, which zoom comes next, whether a file may be opened OUTSIDE the app, and what a failure says. No DOM, no
 * PDF.js.
 *
 * ── WHY THE APP DRAWS PDFs ITSELF (owner decision) ──
 * iOS opens a link inside an installed app's scope in the app's OWN window, which on an iPhone has no Back and no
 * toolbar: no way back but closing the app. Outside every install's scope (the Huddle, on Firebase Storage) iOS gives a
 * file its own viewer, with Done. A redirect cannot borrow that: a navigation that comes back into scope goes straight
 * to the app's window. The New link pack was inside the scope when this was built, and is served outside it now
 * (newlink-config.js → `PACK_BASE`), but its pages are still drawn here, in a panel with a ✕, the same on every phone:
 * the owner's choice when the alternative was only to serve the pack from Firebase.
 *
 * ── THE ONE RULE THAT IS EASY TO UNDO ──
 * `canOpenOutside` decides whether the viewer may offer "Open the PDF on its own". NOT where the app runs installed AND
 * the file is inside its scope: that is the trap the viewer exists to remove.
 */

/** Zoom, as a multiple of "the page fits the box" (pageLayout): a phone reads a sheet's weekly grid at 2× or 3×. */
export const ZOOM_STEPS = Object.freeze([1, 1.5, 2, 3]);

/**
 * At most two device pixels per CSS pixel. An iPhone's 3× costs 2.25 times the memory for a difference nobody reads,
 * and iOS kills a tab that holds too much canvas.
 */
export const MAX_DEVICE_PIXEL_RATIO = 2;

/**
 * The most pixels one page's canvas may hold (3 MP, about 12 MB). At 3× zoom an A4 page on a phone would want over 7
 * MP; past this cap it is drawn a little softer instead.
 */
export const MAX_CANVAS_PIXELS = 3_145_728;

/** The widest a page is drawn at 1×, in CSS pixels: wider, on a desktop, is a sheet you scroll sideways to read. */
export const MAX_FIT_WIDTH = 960;

/**
 * The next zoom step in a direction, or the current one at either end.
 * @param {number} current  a value from ZOOM_STEPS (anything else snaps to the nearest step first)
 * @param {1|-1} direction  1 = in, -1 = out
 * @returns {number}
 */
export function zoomAfter(current, direction) {
    let at = ZOOM_STEPS.indexOf(current);
    if (at < 0) {
        at = ZOOM_STEPS.reduce((best, step, i) => (Math.abs(step - current) < Math.abs(ZOOM_STEPS[best] - current) ? i : best), 0);
    }
    const next = Math.min(ZOOM_STEPS.length - 1, Math.max(0, at + direction));
    return ZOOM_STEPS[next];
}

/** "100%", "150%". @param {number} zoom */
export const zoomLabel = (zoom) => `${Math.round(zoom * 100)}%`;

/**
 * How one page is drawn: its size on screen and the size of the canvas behind it.
 *
 * @param {object} p
 * @param {number} p.pageWidth   the page's width at scale 1 (PDF points)
 * @param {number} p.pageHeight  its height at scale 1
 * @param {number} p.boxWidth    the width the page may fill at 1× zoom, in CSS pixels
 * @param {number} [p.boxHeight] the height a LANDSCAPE page may fill at 1× zoom; 0 or absent fits the width only. A
 *   slide fitted to the width alone runs off the bottom of a laptop's window, where "−" is disabled. A PORTRAIT sheet
 *   keeps the width fit and is scrolled: fitted to a laptop's height an A4 page would be 314px wide and unreadable.
 * @param {number} [p.zoom]      a ZOOM_STEPS value
 * @param {number} [p.dpr]       window.devicePixelRatio
 * @param {number} [p.maxPixels] the canvas pixel cap
 * @returns {{ cssWidth: number, cssHeight: number, pixelWidth: number, pixelHeight: number, scale: number }}
 *   `scale` is what PDF.js's getViewport takes to fill `pixelWidth`
 */
export function pageLayout({ pageWidth, pageHeight, boxWidth, boxHeight = 0, zoom = 1, dpr = 1, maxPixels = MAX_CANVAS_PIXELS }) {
    let fit = Math.min(MAX_FIT_WIDTH, Math.floor(boxWidth));
    if (boxHeight > 0 && pageWidth > pageHeight) fit = Math.min(fit, Math.floor(boxHeight * pageWidth / pageHeight));
    fit = Math.max(1, fit);
    const cssWidth = Math.max(1, Math.floor(fit * zoom));
    const cssHeight = Math.max(1, Math.round(cssWidth * pageHeight / pageWidth));
    let density = Math.min(Math.max(dpr || 1, 1), MAX_DEVICE_PIXEL_RATIO);
    if (cssWidth * cssHeight * density * density > maxPixels) density = Math.sqrt(maxPixels / (cssWidth * cssHeight));
    const pixelWidth = Math.max(1, Math.floor(cssWidth * density));
    const pixelHeight = Math.max(1, Math.floor(cssHeight * density));
    return { cssWidth, cssHeight, pixelWidth, pixelHeight, scale: pixelWidth / pageWidth };
}

/**
 * May the viewer offer to open this file OUTSIDE the app?
 *
 * In a browser tab, always: it opens in a tab of its own, with a way back. In an installed app, only when the file is
 * OUTSIDE the app's scope, where the phone opens it in its own viewer; inside it is the trap in the header.
 *
 * The scope is the folder the app's pages are in (manifest.json `scope: "./"`): `/` on Firebase, `/roster-app/` on the
 * GitHub Pages mirror.
 *
 * @param {{ fileUrl: string, pageUrl: string, standalone: boolean }} p
 * @returns {boolean}
 */
export function canOpenOutside({ fileUrl, pageUrl, standalone }) {
    if (!standalone) return true;
    let file, scope;
    try {
        file = new URL(fileUrl, pageUrl);
        scope = new URL('./', pageUrl);
    } catch {
        return false;   // an address we cannot read is not one to send a reader to
    }
    return !(file.origin === scope.origin && file.pathname.startsWith(scope.pathname));
}

/**
 * A click the viewer should take over: the main button with no modifier. The rest keep the browser's own meaning (a new
 * tab or window).
 * @param {{ button?: number, metaKey?: boolean, ctrlKey?: boolean, shiftKey?: boolean, altKey?: boolean, defaultPrevented?: boolean }} e
 */
export function isPlainClick(e) {
    return (e.button ?? 0) === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;
}

/**
 * What went wrong, in the three kinds a reader can act on differently.
 *  - `connection`: no signal, or the file took too long to arrive.
 *  - `gone`: the address answered 404. The page's list and the pack can be a release apart, either way round, so the
 *    words never say the file has gone, and a reload in a minute is right for both.
 *  - `broken`: anything else (a server error, a file PDF.js could not read), the admin's problem.
 * @param {{ online?: boolean, status?: number, timedOut?: boolean, networkError?: boolean }} p
 * @returns {'connection'|'gone'|'broken'}
 */
export function classifyFailure({ online = true, status, timedOut = false, networkError = false }) {
    if (!online || timedOut || networkError) return 'connection';
    if (status === 404 || status === 410) return 'gone';
    return 'broken';
}

/** What each kind of failure says. */
export const FAILURE_TEXT = Object.freeze({
    connection: 'This file needs a connection. Check your signal, then try again.',
    gone: 'This file isn’t available at the moment. It may have just been updated. Reload the page in a minute to see the current files.',
    broken: 'This file could not be shown. Try again, and tell the admin if it keeps happening.',
});

/**
 * What the failure's one button DOES. A file GONE from the pack answers 404 at the same address every time, so its
 * button reloads the page; the other two retry the file.
 * @param {'connection'|'gone'|'broken'} kind
 * @returns {{ label: string, reload: boolean }}
 */
export function failureAction(kind) {
    return kind === 'gone' ? { label: 'Reload the page', reload: true } : { label: 'Try again', reload: false };
}

/**
 * Can this browser run the vendored PDF.js at all? Asked BEFORE the library loads, so a phone too old for it is told so
 * instead of being handed a library that fails part-way (pdf-viewer.js's header, THE LIBRARY).
 *
 * PDF.js 6's legacy build targets Safari 18 and brings stand-ins for most newer calls, but not for these two, which it
 * calls on every file: `Promise.withResolvers` and `ArrayBuffer.prototype.transferToFixedLength` (the worker, for every
 * font). Both arrived in Safari 17.4 and Chrome 114/119, so an iPhone on iOS 16.4–17.3 fails here. A browser that
 * passes but is older than the build's target loads it, and a file it then cannot read gets the ordinary "could not be
 * shown" failure. A re-vendor re-checks the list: dependency-pin-parity.test.mjs says how.
 *
 * @param {{ Promise?: any, ArrayBuffer?: any }} [env]  the globals to test
 * @returns {boolean}
 */
export function libraryCanRun(env = globalThis) {
    return typeof env?.Promise?.withResolvers === 'function'
        && typeof env?.ArrayBuffer?.prototype?.transferToFixedLength === 'function';
}

/**
 * What the viewer says on a device that cannot run it, by whether "Open the PDF on its own" is offered beneath. Where
 * it is not (the app installed, the file inside its scope) a browser tab is the way to the file. "Device", not "phone":
 * a Mac's Safari before 17.4 meets the same words.
 * @param {{ outside: boolean }} p
 * @returns {string}
 */
export function unsupportedText({ outside }) {
    return outside
        ? 'This device’s software is too old to show files inside the app. Use ‘Open the PDF on its own’, below, to read it.'
        : 'This device’s software is too old to show files inside the app. To read it now, open Marylebone Roster in your browser instead of from the home screen. Updating the device’s software will let files open here.';
}

/** What a page says in its own box when the file opened but that page could not be drawn. */
export const PAGE_FAILURE_TEXT = 'This page could not be shown.';

/** "Page 3 of 8" — each page's name to a screen reader. @param {number} n @param {number} total */
export const pageLabel = (n, total) => `Page ${n} of ${total}`;

/** "1 page", "15 pages". @param {number} total */
export const pagesLabel = (total) => `${total} ${total === 1 ? 'page' : 'pages'}`;

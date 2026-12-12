// @ts-check
/**
 * fake-dom.mjs — the ONE stand-in for the browser's DOM in unit tests: a real HTML parser and selector engine
 * (linkedom, vendored in test-fixtures/vendor/ so it needs nothing installed — never served to staff), so a test's page answers every selector the way a
 * browser would, not only the ones its author thought of.
 *
 * WHY: a hand-built fake (`querySelector: sel => sel === '#x' ? … : null`) is a second, private copy of the page,
 * and it drifts. The outside review of 12 Dec 2026 found a password lost on reconnect that the unit suite passed:
 * its fake answered `input[type="password"]` whatever the box's type, so it could not see a password typed with
 * Show on. A real DOM answers by the attribute, as the phone does. `test/fake-dom-ratchet.test.mjs` holds the count
 * of hand-built selector fakes so it can only fall.
 *
 * What it is NOT: a layout engine. Sizes, scrolling, `getComputedStyle` and focus order across real CSS are the
 * browser lanes' (e2e/), and a test that needs them belongs there.
 *
 * Use:
 *   const { document, window } = domFrom(`<form id="f"><input id="pw" type="password"></form>`);
 *   const restore = installDom(document, window);   // as globalThis.document / window / Node / HTMLElement …
 *   … import the module under test AFTER install, if it reads `document` at load …
 *   restore();
 */
import { parseHTML } from '../test-fixtures/vendor/linkedom-0.18.15.mjs';   // vendored: runs with nothing installed

/**
 * A fresh document holding `bodyHtml` in its body.
 * @param {string} [bodyHtml]
 * @returns {{ document: Document, window: Window & typeof globalThis }}
 */
export function domFrom(bodyHtml = '') {
    const { document, window } = parseHTML(`<!doctype html><html lang="en"><head></head><body>${bodyHtml}</body></html>`);
    return { document: /** @type {Document} */ (/** @type {unknown} */ (document)), window: /** @type {any} */ (window) };
}

/** The constructors a module may reach for by bare name (`instanceof HTMLElement`, `new Event(…)`). */
const GLOBALS = ['Node', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLSelectElement',
    'HTMLFormElement', 'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'DocumentFragment', 'Text'];

/**
 * Make `document` (and `window`'s constructors) the globals the module under test reads. Returns a function that
 * puts back whatever was there, so one file's DOM never leaks into the next test.
 * @param {Document} document
 * @param {any} [window]
 * @returns {() => void}
 */
export function installDom(document, window = /** @type {any} */ (document).defaultView) {
    const g = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
    const keys = ['document', ...GLOBALS.filter(k => window && k in window)];
    const before = new Map(keys.map(k => [k, Object.getOwnPropertyDescriptor(g, k)]));
    Object.defineProperty(g, 'document', { value: document, configurable: true, writable: true });
    for (const k of keys.slice(1)) Object.defineProperty(g, k, { value: window[k], configurable: true, writable: true });
    return () => {
        for (const [k, d] of before) {
            if (d) Object.defineProperty(g, k, d); else delete g[k];
        }
    };
}

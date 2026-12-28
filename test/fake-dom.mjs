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
import assert, { AssertionError } from 'node:assert/strict';
import { parseHTML } from '../test-fixtures/vendor/linkedom-0.18.15.mjs';   // vendored: runs with nothing installed

// ── FIVE BROWSER BEHAVIOURS LINKEDOM LEAVES OUT, which a form's code relies on ───────────────────────────────────
// Filled in once, on linkedom's own prototypes, so every document this file draws has them:
//   1. a `<select>`'s value can be SET (choosing the first option with that value, or none), and READ as a browser
//      reads it: the first option when none is marked, '' once set to a value it lacks — linkedom has a getter only,
//      and answers `undefined`; `selectedIndex` reads and sets the same choice by position (-1 for none), which
//      linkedom leaves `undefined`;
//   2. `focus()` moves `document.activeElement` to an element a browser would focus, and does NOTHING to any other:
//      one that is not focusable (a `<div>` with no tabindex), disabled, hidden, in an inert or closed part of the page,
//      or not in the page at all; `blur()` gives the focus back to the body. linkedom only fires the events;
//   3. what is TYPED in a text box is its value and never its `value` attribute, which is only what it began with;
//   4. `new Option(text, value, defaultSelected, selected)` — made in the installed document (`installDom`).
//   5. a tick box or radio READS `checked`: ticked in the page's markup it is ticked, set it is what was set, and
//      choosing a radio unticks the others of its name — linkedom has no `checked` at all, so a box the markup ticks
//      read `undefined` (found 25 Dec 2026, once tests ran on the page's own rows). One difference from a browser,
//      on purpose: the tick is KEPT in the `checked` attribute, because that is where linkedom's `:checked` looks,
//      and the app finds its ticked boxes by that selector.
{
    const { document: probe } = parseHTML('<!doctype html><html><body></body></html>');
    const proto = (/** @type {string} */ tag) => Object.getPrototypeOf(probe.createElement(tag));
    Object.defineProperty(proto('select'), 'value', {
        configurable: true,
        get() {
            const chosen = [...this.querySelectorAll('option[selected]')].at(-1);   // two marked: a browser shows the last
            if (chosen) return chosen.value;
            // A drop-down with nothing marked shows its first option, as a browser's does; one SET to a value it
            // lacks shows none, and reads '' — until its options change, when a browser chooses the first again.
            const none = this._fakeDomNone === [...this.options].map(o => o.value).join('\n');
            return none ? '' : (this.querySelector('option:not([disabled])')?.value ?? '');
        },
        set(v) {
            const want = String(v);
            let found = false;
            for (const o of /** @type {HTMLOptionElement[]} */ ([...this.options])) {
                const pick = !found && o.value === want;
                o.toggleAttribute('selected', pick);
                if (pick) found = true;
            }
            this._fakeDomNone = found ? null : [...this.options].map(o => o.value).join('\n');
        },
    });
    Object.defineProperty(proto('select'), 'selectedIndex', {
        configurable: true,
        get() {
            const options = /** @type {HTMLOptionElement[]} */ ([...this.options]);
            const marked = options.map(o => o.hasAttribute('selected')).lastIndexOf(true);
            if (marked !== -1) return marked;
            const none = this._fakeDomNone === options.map(o => o.value).join('\n');
            return none ? -1 : options.findIndex(o => !o.hasAttribute('disabled'));
        },
        set(i) {
            const options = /** @type {HTMLOptionElement[]} */ ([...this.options]);
            options.forEach((o, at) => o.toggleAttribute('selected', at === Number(i)));
            this._fakeDomNone = options[Number(i)] ? null : options.map(o => o.value).join('\n');
        },
    });
    // The kinds of box whose value IS their attribute (HTML: the default modes), and so not typed text.
    const ATTRIBUTE_VALUE = /^(hidden|submit|button|reset|image|checkbox|radio)$/i;
    const inputValue = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(proto('input'), 'value'));
    Object.defineProperty(proto('input'), 'value', {
        configurable: true,
        get() { return this._fakeDomTyped ?? inputValue.get?.call(this) ?? ''; },
        set(v) { if (ATTRIBUTE_VALUE.test(this.getAttribute('type') || '')) inputValue.set?.call(this, v); else this._fakeDomTyped = String(v ?? ''); },
    });
    Object.defineProperty(proto('input'), 'checked', {
        configurable: true,
        get() { return this.hasAttribute('checked'); },
        set(v) {
            this.toggleAttribute('checked', !!v);
            const name = this.getAttribute('name');
            if (!v || !name || this.getAttribute('type') !== 'radio') return;
            for (const other of (this.closest('form') ?? this.ownerDocument).querySelectorAll('input[type="radio"]')) {
                if (other !== this && other.getAttribute('name') === name) other.removeAttribute('checked');
            }
        },
    });
    const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, [tabindex], [contenteditable]:not([contenteditable="false"])';
    // Not drawn, or not to be reached: in this element or round it. (A `display` from a stylesheet is the browser lanes'.)
    const OUT_OF_REACH = '[hidden], [inert], [style*="display:none"], [style*="display: none"], [style*="visibility:hidden"], [style*="visibility: hidden"], dialog:not([open])';
    /** @param {any} el */
    const takesFocus = (el) => el.isConnected && el.matches(FOCUSABLE) && !el.disabled && !el.closest(OUT_OF_REACH)
        && !(el.matches('button, input, select, textarea') && el.closest('fieldset[disabled]'))
        && !(el.closest('details:not([open])') && !el.matches('summary'));
    const elementProto = Object.getPrototypeOf(proto('button'));   // HTMLElement
    const { focus: linkedomFocus, blur: linkedomBlur } = elementProto;
    // Scrolling needs a layout: a page may ask for it here, and nothing moves.
    elementProto.scrollIntoView = function scrollIntoView() {};
    elementProto.focus = function focus() {
        if (!takesFocus(this)) return;
        /** @type {any} */ (this.ownerDocument)._fakeDomActive = this;
        linkedomFocus.call(this);
    };
    elementProto.blur = function blur() {
        const page = /** @type {any} */ (this.ownerDocument);
        if (page._fakeDomActive === this) page._fakeDomActive = null;
        linkedomBlur.call(this);
    };
    // Nothing is laid out here, so nothing has a box: a test about what is on screen gives its own elements one.
    proto('div').getClientRects ??= () => [];
    Object.defineProperty(Object.getPrototypeOf(probe), 'activeElement', {
        configurable: true,
        get() { const a = this._fakeDomActive; return a?.isConnected ? a : this.body; },
        set(v) { this._fakeDomActive = v; },
    });
}

// ── A FAILED COMPARISON OF TWO ELEMENTS FAILS AT ONCE, AND SAYS WHICH TWO ───────────────────────────────────────
// `assert.equal(document.activeElement, button)` is how a test asks where the focus is. When it FAILS, Node prints
// both operands in full to show how they differ: every getter, a thousand levels deep. An element leads to its
// document, the document to its window, and the window to everything, so the printing never ends: measured on a
// three-element page (25 Dec 2026), the test did not fail — it hung, and ate memory until the system killed it. A broken
// rule then shows as a suite that never finishes and names no test. So the four identity comparisons are wrapped
// ONCE, here, for every file that draws a page: handed an element they decide exactly as before (`Object.is`) and a
// failure names the two — `got <body>, wanted <button#save>`, operator `sameElement`. Handed anything else they are
// Node's own, untouched.
// A DEEP comparison is not wrapped (none is handed an element today): compare ids, or `a === b`, in an array.
{
    const isNode = (/** @type {any} */ v) => v !== null && typeof v === 'object' && typeof v.nodeType === 'number' && 'ownerDocument' in v;
    const named = (/** @type {any} */ v) => !isNode(v) ? String(v) : v.nodeType !== 1 ? String(v.nodeName)
        : `<${v.localName}${v.id ? `#${v.id}` : ''}${String(v.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).map(c => `.${c}`).join('')}>`;
    const strict = /** @type {Record<string, Function>} */ (/** @type {unknown} */ (assert));
    for (const [name, wantSame] of /** @type {[string, boolean][]} */ ([['equal', true], ['strictEqual', true], ['notEqual', false], ['notStrictEqual', false]])) {
        const nodes = strict[name];
        strict[name] = function sameElement(/** @type {unknown} */ actual, /** @type {unknown} */ expected, /** @type {unknown[]} */ ...rest) {
            if (!isNode(actual) && !isNode(expected)) return nodes.call(this, actual, expected, ...rest);
            if (Object.is(actual, expected) === wantSame) return undefined;
            if (rest[0] instanceof Error) throw rest[0];
            const said = wantSame ? `got ${named(actual)}, wanted ${named(expected)}` : `both are ${named(actual)}`;
            throw new AssertionError({ message: rest[0] ? `${rest[0]} — ${said}` : said, actual: named(actual), expected: named(expected), operator: 'sameElement', stackStartFn: sameElement });
        };
    }
}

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
    /** `new Option(…)`, as a browser's: an `<option>` of the installed document.
     *  @param {string} [text] @param {string} [value] @param {boolean} [defaultSelected] @param {boolean} [selected] */
    function Option(text = '', value, defaultSelected = false, selected = false) {
        const o = document.createElement('option');
        o.textContent = text;
        o.setAttribute('value', value === undefined ? text : String(value));
        if (defaultSelected || selected) o.setAttribute('selected', '');
        return o;
    }
    before.set('Option', Object.getOwnPropertyDescriptor(g, 'Option'));
    Object.defineProperty(g, 'Option', { value: Option, configurable: true, writable: true });
    return () => {
        for (const [k, d] of before) {
            if (d) Object.defineProperty(g, k, d); else delete g[k];
        }
    };
}

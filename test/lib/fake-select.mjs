// @ts-check
/**
 * test/lib/fake-select.mjs — a `<select>` without a page, for the suites that drive the Pay Calculator's Grade and Settings boxes.
 *
 * It keeps the two HTML rules those modules depend on: setting `.value` to a value no option carries selects NOTHING (value ''
 * and selectedIndex -1), and a dropdown that gains options while nothing has been chosen shows its first one.
 * A helper here, not a test: the lane runner reads `*.test.mjs`.
 */

/** A `classList` that can be read back. */
export const classes = () => {
    const s = new Set();
    return {
        add: (/** @type {string} */ x) => s.add(x), remove: (/** @type {string} */ x) => s.delete(x),
        contains: (/** @type {string} */ x) => s.has(x),
        toggle(/** @type {string} */ x, /** @type {boolean} [on] */ on) { (on === undefined ? !s.has(x) : on) ? s.add(x) : s.delete(x); return s.has(x); },
    };
};
export const fakeOption = (/** @type {string} */ value = '', /** @type {string} */ text = '') =>
    ({ tagName: 'OPTION', value, textContent: text, disabled: false });
/** @returns {any} */
export const fakeOptgroup = () => ({ tagName: 'OPTGROUP', label: '', children: [],
    appendChild(/** @type {any} */ c) { /** @type {any} */ (this).children.push(c); return c; } });

/** @param {string} [id] @returns {any} */
export function fakeSelect(id = '') {
    /** @type {any} */ const sel = {
        id, tagName: 'SELECT', /** @type {any[]} */ children: [], classList: classes(),
        _chosen: /** @type {any} */ (null), _cleared: false,
        get options() { return this.children.flatMap((/** @type {any} */ c) => c.tagName === 'OPTGROUP' ? c.children : [c]); },
        get selectedIndex() {
            const opts = this.options;
            if (this._chosen && opts.includes(this._chosen)) return opts.indexOf(this._chosen);
            return this._cleared || !opts.length ? -1 : 0;
        },
        get value() { const i = this.selectedIndex; return i === -1 ? '' : this.options[i].value; },
        set value(v) {
            this._chosen = this.options.find((/** @type {any} */ o) => o.value === String(v)) ?? null;
            this._cleared = !this._chosen;
        },
        set innerHTML(_v) { this.children = []; this._chosen = null; this._cleared = false; },
        get innerHTML() { return ''; },
        appendChild(/** @type {any} */ c) { this.children.push(c); this._cleared = false; return c; },
        insertBefore(/** @type {any} */ c, /** @type {any} */ ref) {
            const nodes = c.nodeType === 11 ? c.children.splice(0) : [c];   // a fragment moves its children
            const i = ref ? this.children.indexOf(ref) : -1;
            if (i === -1) this.children.push(...nodes); else this.children.splice(i, 0, ...nodes);
            this._cleared = false;
            return c;
        },
        querySelector: (/** @type {string} */ q) => (q === 'optgroup' ? (sel.children.find((/** @type {any} */ c) => c.tagName === 'OPTGROUP') ?? null) : null),
        /** @type {Record<string, Function[]>} */ listeners: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (this.listeners[t] ||= []).push(f); },
        fire(/** @type {string} */ t) { for (const f of this.listeners[t] || []) f({ target: this }); },
        dispatchEvent(/** @type {any} */ e) { for (const f of this.listeners[e.type] || []) f(e); return true; },
    };
    return sel;
}
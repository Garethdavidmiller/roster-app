// @ts-check
// @lane unit
/**
 * nav-rail.test.mjs — the drawer standing as a RAIL (nav-rail.js): what a screen reader is told, both ways, and that a
 * drawer open when the screen widens is closed by its own ✕ rather than left holding its history entry. The browser
 * proof — shown, beside the page, one click to another page — is satin-pages.spec.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNavRail, setNavRail } from '../nav-rail.js';

/** A page with a drawer, as nav-panel-markup.js writes it: closed, a dialog, hidden. @param {{ open?: boolean }} [o] */
function page({ open = false } = {}) {
    const attrs = new Map([['role', 'dialog'], ['aria-modal', 'true']]);
    if (!open) attrs.set('aria-hidden', 'true');
    const classes = new Set(open ? ['open'] : []);
    let closes = 0;
    const panel = {
        getAttribute: (/** @type {string} */ k) => attrs.get(k) ?? null,
        setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs.set(k, v); },
        removeAttribute: (/** @type {string} */ k) => { attrs.delete(k); },
        classList: { contains: (/** @type {string} */ c) => classes.has(c) },
    };
    const close = { click: () => { closes++; classes.delete('open'); } };
    const doc = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => ({ navPanel: panel, navPanelClose: close })[id] ?? null });
    return { doc, attrs, closes: () => closes };
}

test('a rail is the page\'s navigation: shown to a screen reader, and no dialog', () => {
    const p = page();
    setNavRail(true, p.doc);
    assert.equal(isNavRail(), true);
    assert.equal(p.attrs.get('role'), 'navigation');
    assert.equal(p.attrs.has('aria-hidden'), false, 'a rail on screen is never aria-hidden');
    assert.equal(p.attrs.has('aria-modal'), false, 'nothing traps the keyboard in a rail');
});

test('back to a drawer: a closed dialog again, hidden', () => {
    const p = page();
    setNavRail(true, p.doc);
    setNavRail(false, p.doc);
    assert.equal(isNavRail(), false);
    assert.equal(p.attrs.get('role'), 'dialog');
    assert.equal(p.attrs.get('aria-modal'), 'true');
    assert.equal(p.attrs.get('aria-hidden'), 'true');
});

test('a drawer OPEN when the screen widens is closed by its own ✕ — its history entry and scroll lock given back', () => {
    const p = page({ open: true });
    setNavRail(true, p.doc);
    assert.equal(p.closes(), 1);
    assert.equal(p.attrs.has('aria-hidden'), false);
});

test('an open drawer narrowed back stays visible to a screen reader', () => {
    const p = page({ open: true });
    setNavRail(false, p.doc);
    assert.equal(p.closes(), 0, 'narrowing closes nothing');
    assert.equal(p.attrs.has('aria-hidden'), false, 'it is open: not hidden');
});

test('before the drawer exists it only remembers, for the drawer built next to ask', () => {
    setNavRail(true, /** @type {any} */ ({ getElementById: () => null }));
    assert.equal(isNavRail(), true);
    setNavRail(false, /** @type {any} */ ({ getElementById: () => null }));
    assert.equal(isNavRail(), false);
});

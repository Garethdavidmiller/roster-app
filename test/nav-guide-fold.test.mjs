// @lane unit
/**
 * nav-guide-fold.test.mjs — the drawer's guide list follows the Reference fold, and the search box is never left dead.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/nav-guide-fold.test.mjs   (part of `npm run test:unit`)
 *
 * It drives the REAL `initNavPanel` on a small fake DOM whose `hidden` and `class` setters fire the MutationObservers
 * the modules rely on.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);
const R = new URL('./', REPO_ROOT_URL).href;

mock.module(R + 'session.js', { namedExports: { forgetSession: () => {} } });
mock.module(R + 'firebase-client.js', { namedExports: {
    getLatestCircular: async () => null, getLatestNewsletter: async () => null, getLatestHuddle: async () => null, isSafeStorageUrl: () => true,
    resolveDocumentOpenUrl: () => null, fetchSignedDocumentUrl: async () => null, currentUserAfterBoot: async () => ({ uid: 'u' }),
    auth: {}, onAuthStateChanged: () => () => {} } });
mock.module(R + 'notif.js', { namedExports: { notifSupported: () => false, peekNotifState: async () => 'off-default',
    enableNotifications: async () => 'on', disableNotifications: async () => 'off-default', releaseDevicePush: async () => {} } });
mock.module(R + 'overlay.js', { namedExports: { holdPageBehind: () => () => {}, letGoOfTheGone() {}, lockBodyScroll() {}, unlockBodyScroll() {}, pushEntry() {}, suppressNextPop() {}, pinCloseButton() {},
    registerPopInterceptor() {}, whenHistorySettled: (fn) => fn(), watchScrollFade: () => () => {}, closeOnBackdropTap() {}, arriving() {}, openPlaceHere() {}, hasPlace: () => true, isPlainClick: () => true, confirmDialog: async () => true } });
installMemoryStorage();   // the real ls.js, over empty memory storage
mock.module(R + 'usage-reporter.js', { namedExports: { recordUsage() {}, recordOpen() {} } });

/** Observers by target, fired by hand when an attribute they watch changes. */
const observers = [];
globalThis.MutationObserver = class { constructor(cb) { this.cb = cb; } observe(t, o) { observers.push({ t, o, cb: this.cb }); } };
const fire = (el, attr) => observers.filter(x => x.t === el && x.o.attributeFilter.includes(attr)).forEach(x => x.cb());

function el(id) {
    const attrs = new Map(); const cls = new Set(); const on = {};
    const e = {
        id, on, dataset: {}, style: {}, textContent: '', value: '', _hidden: false,
        get hidden() { return this._hidden; }, set hidden(v) { const c = this._hidden !== !!v; this._hidden = !!v; if (c) fire(this, 'hidden'); },
        classList: { add: (c) => { const n = !cls.has(c); cls.add(c); if (n) fire(e, 'class'); }, remove: (c) => { const n = cls.has(c); cls.delete(c); if (n) fire(e, 'class'); },
            toggle: (c, on2) => { on2 ? e.classList.add(c) : e.classList.remove(c); }, contains: (c) => cls.has(c) },
        addEventListener: (t, fn) => { on[t] = fn; }, removeEventListener() {},
        setAttribute: (k, v) => attrs.set(k, String(v)), removeAttribute: (k) => attrs.delete(k), getAttribute: (k) => attrs.has(k) ? attrs.get(k) : null,
        hasAttribute: (k) => attrs.has(k), focus() { document.activeElement = e; }, blur() {}, remove() {}, appendChild() {}, append() {}, querySelector: () => null, querySelectorAll: () => [],
        getBoundingClientRect: () => ({ top: 0 }),
    };
    return e;
}
const els = new Map();
globalThis.document = { getElementById: (id) => { if (!els.has(id)) els.set(id, el(id)); return els.get(id); },
    createElement: () => el('x'), body: el('body'), activeElement: null,
    addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
const location = { pathname: '/admin.html', search: '', hash: '', href: 'https://x/admin.html', replace() {} };
globalThis.window = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }), setTimeout, clearTimeout, location, open: () => null };
globalThis.location = location;
globalThis.history = { pushState() {}, back() {}, state: null };

const { initNavPanel } = await import(R + 'nav-panel.js');
const { wireSearchBox } = await import(R + 'nav-guide-fold.js');

test('the Reference fold hides its list, says so, and brings it back — a search in between leaves it alone', () => {
    initNavPanel({ currentPage: 'admin', memberName: 'A. Test', onSignOut() {} });
    const toggle = document.getElementById('navGuidesToggle');
    toggle.setAttribute('aria-expanded', 'true');      // as injectNavPanel renders it
    const list = document.getElementById('navGuidesList');
    toggle.on.click();
    assert.deepEqual([toggle.getAttribute('aria-expanded'), list.hidden], ['false', true], 'folded: the list is still on screen, or the heading says it is open');
    // Folded, the menu closed and opened again: still folded. The search once un-hid the whole list beneath a folded
    // heading as it cleared itself (review, 21 Nov 2026); it no longer touches the list at all.
    document.getElementById('navMenuBtn').on.click();
    document.getElementById('navPanelClose').on.click();
    document.getElementById('navMenuBtn').on.click();
    assert.deepEqual([toggle.getAttribute('aria-expanded'), list.hidden], ['false', true], 'the list came back under a folded heading');
    toggle.on.click();
    assert.deepEqual([toggle.getAttribute('aria-expanded'), list.hidden], ['true', false], 'unfolded, and the heading still says collapsed, or the list is gone');
});

// Its first try failed on a page with no signal, and the box then stayed dead until the page was reloaded (whole-app audit, 22 Dec 2026).
test('the search module, when it could not load, is asked for again on the next visit to the box — and once loaded, never again', async (t) => {
    // The start-up is made to fail where it reaches for its results list: the box answers that as it answers no signal.
    const real = document.getElementById;
    t.after(() => { document.getElementById = real; });
    let asked = 0, signal = false;
    document.getElementById = (id) => {
        if (id === 'navGuideSearchResults') { asked += 1; if (!signal) throw new Error('no signal'); }
        return real(id);
    };
    wireSearchBox({ gates: { isAdmin: false, canOpenNewlink: true, canOpenSelector: true, isNotOtherStaff: true }, currentPage: 'admin', openHere() {} });
    const visit = async () => { asked = 0; real('navGuideSearchInput').on.focus(); for (let i = 0; i < 60 && !asked; i++) await new Promise(r => setTimeout(r, 5)); return asked > 0; };
    assert.equal(await visit(), true, 'premise: the first visit asks for the search');
    assert.match(real('navGuideSearchStatus').textContent, /unavailable/, 'a search that could not start said nothing');
    signal = true;
    assert.equal(await visit(), true, 'the box stayed dead after one failure');
    assert.equal(await visit(), false, 'a search that has started was started over again');
});

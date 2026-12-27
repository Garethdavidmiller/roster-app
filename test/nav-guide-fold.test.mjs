// @lane unit
/**
 * nav-guide-fold.test.mjs — the drawer's guide list follows the Reference fold, query or none.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/nav-guide-fold.test.mjs   (part of `npm run test:unit`)
 *
 * Reference folded while a search was showing, then the drawer closed and reopened: the reopen clears
 * the query, and `render()` un-hid the full guide list beneath a heading still marked folded — every
 * guide visible and reachable by Tab under a collapsed arrow (review, 21 Nov 2026). It drives the REAL
 * `initNavPanel` and `initGuideSearch` on a small fake DOM whose `hidden` and `class` setters fire the
 * MutationObservers the two modules rely on.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);
const R = new URL('./', REPO_ROOT_URL).href;

mock.module(R + 'firebase-client.js', { namedExports: {
    getLatestCircular: async () => null, getLatestNewsletter: async () => null, getLatestHuddle: async () => null, isSafeStorageUrl: () => true,
    resolveDocumentOpenUrl: () => null, fetchSignedDocumentUrl: async () => null, currentUserAfterBoot: async () => ({ uid: 'u' }),
    auth: {}, onAuthStateChanged: () => () => {} } });
mock.module(R + 'notif.js', { namedExports: { notifSupported: () => false, peekNotifState: async () => 'off-default',
    enableNotifications: async () => 'on', disableNotifications: async () => 'off-default', releaseDevicePush: async () => {}, onPagesMirror: () => false } });
mock.module(R + 'overlay.js', { namedExports: { lockBodyScroll() {}, unlockBodyScroll() {}, pushEntry() {}, suppressNextPop() {}, pinCloseButton() {},
    registerPopInterceptor() {}, whenHistorySettled: (fn) => fn(), watchScrollFade: () => () => {}, closeOnBackdropTap() {}, arriving() {}, isPlainClick: () => true, confirmDialog: async () => true } });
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
const { initGuideSearch } = await import(R + 'nav-guide-search.js');
const { wireGuideFold } = await import(R + 'nav-guide-fold.js');

test('fold Reference with a query, close and reopen the drawer', () => {
    initNavPanel({ currentPage: 'admin', memberName: 'A. Test', onSignOut() {} });
    const toggle = document.getElementById('navGuidesToggle');
    toggle.setAttribute('aria-expanded', 'true');      // as injectNavPanel renders it
    const input = document.getElementById('navGuideSearchInput');
    const list = document.getElementById('navGuidesList');
    const panel = document.getElementById('navPanel');
    initGuideSearch({ guides: [{ icon: 'x', label: 'Railcard Guide', url: './railcard-guide.html', openId: 'guide-railcard' }] });
    document.getElementById('navMenuBtn').on.click();   // open (class change → observer records wasOpen)
    input.value = 'railcard'; input.on.input();
    assert.equal(list.hidden, true, 'results replace the static list');
    toggle.on.click();                                   // fold Reference
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(list.hidden, true, 'folded: list hidden');
    document.getElementById('navPanelClose').on.click(); // close
    document.getElementById('navMenuBtn').on.click();   // reopen → the observer clears the query
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'premise: still folded after the reopen');
    assert.equal(list.hidden, true, 'the static list stays hidden under a folded Reference heading');
    // CONTROL: unfolding shows it again — the fix follows the fold, it does not pin the list shut.
    toggle.on.click();
    assert.equal(list.hidden, false, 'unfolded: the list is back');
    // The heading SAYS it is open again, and folding with NO query hides the list too (test audit, 22 Dec 2026):
    // every fold above had a query behind it, so a fold that hid the list only while searching passed, and so
    // did a heading left saying "collapsed" over a list on screen.
    assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'unfolded, and the heading still says collapsed');
    assert.equal(document.getElementById('navGuideSearchResults').dataset.gsActive === '1', false, 'premise: no search is showing now');
    toggle.on.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(list.hidden, true, 'folded with no query: the list is still on screen');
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
    wireGuideFold();
    const visit = async () => { asked = 0; real('navGuideSearchInput').on.focus(); for (let i = 0; i < 60 && !asked; i++) await new Promise(r => setTimeout(r, 5)); return asked > 0; };
    assert.equal(await visit(), true, 'premise: the first visit asks for the search');
    assert.match(real('navGuideSearchStatus').textContent, /unavailable/, 'a search that could not start said nothing');
    signal = true;
    assert.equal(await visit(), true, 'the box stayed dead after one failure');
    assert.equal(await visit(), false, 'a search that has started was started over again');
});

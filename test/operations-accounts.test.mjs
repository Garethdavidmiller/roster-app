// @lane unit
/**
 * operations-accounts.test.mjs — Account status, read again after Set up accounts (5 Dec 2026).
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-accounts.test.mjs
 *
 * The card read the password statuses once, at load. Set up accounts can take an account back to the
 * surname default (`setupRosterAuth` stamps `resetAt`), and the row went on saying "✓ Own" beside a run
 * result that said the member had been reset, until the page was reloaded. `initAccountStatus` now
 * returns `refresh`, which the page calls after a run and on a return to the tab. This drives the REAL
 * card with a small fake DOM and fakes only at the Firebase boundary, and asserts the row it draws.
 *
 * The member is picked by position from `signInMembers()`, never written down.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ── A DOM, just enough ──────────────────────────────────────────────────────────────────────────
/** Does one simple selector (`.a.b`, `tag`, `tag:disabled`) match? @param {any} el @param {string} sel */
function matches(el, sel) {
    const m = /^([a-z]*)((?:\.[\w-]+)*)(:disabled)?$/i.exec(sel.trim());
    if (!m) throw new Error(`the fake DOM cannot read the selector "${sel}"`);
    const [, tag, cls, disabled] = m;
    if (tag && el.tag !== tag) return false;
    const have = String(el.className).split(/\s+/);
    if (cls && !cls.split('.').filter(Boolean).every(c => have.includes(c))) return false;
    return !disabled || el.disabled === true;
}

function makeEl(tag = 'div') {
    /** @type {any} */
    const el = {
        tag, className: '', dataset: {}, style: {}, disabled: false, type: '', value: '',
        attrs: /** @type {Record<string, string>} */ ({}), children: /** @type {any[]} */ ([]),
        listeners: /** @type {Record<string, Function[]>} */ ({}), _text: '',
        set textContent(v) { this._text = String(v); this.children = []; },
        get textContent() { return this._text + this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); },
        set innerHTML(v) { this._text = String(v); this.children = []; },
        get innerHTML() { return this.textContent; },
        append(/** @type {any[]} */ ...kids) { for (const k of kids) if (k && typeof k === 'object') k._parent = this; this.children.push(...kids); },
        appendChild(/** @type {any} */ k) { k._parent = this; this.children.push(k); return k; },
        remove() { if (this._parent) this._parent.children = this._parent.children.filter((/** @type {any} */ c) => c !== this); },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = String(v); },
        removeAttribute(/** @type {string} */ k) { delete this.attrs[k]; },
        getAttribute(/** @type {string} */ k) { return this.attrs[k] ?? null; },
        addEventListener(/** @type {string} */ ev, /** @type {Function} */ fn) { (this.listeners[ev] ||= []).push(fn); },
        fire(/** @type {string} */ ev) { return Promise.all((this.listeners[ev] || []).map(fn => fn({}))); },
        focus() {},
        /** @param {string} sel */
        querySelectorAll(sel) {
            const parts = sel.split(',');
            /** @type {any[]} */ const out = [];
            (function walk(/** @type {any} */ n) {
                for (const c of n.children) {
                    if (typeof c === 'string') continue;
                    if (parts.some(p => matches(c, p))) out.push(c);
                    walk(c);
                }
            })(this);
            return out;
        },
        /** @param {string} sel */
        querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
        classList: { add() {}, remove() {}, contains() { return false; } },
    };
    return el;
}

/** @type {Record<string, any>} */ let els = {};
globalThis.document = /** @type {any} */ ({
    getElementById: (/** @type {string} */ id) => els[id] ?? null,
    createElement: (/** @type {string} */ tag) => makeEl(tag),
    activeElement: null, body: null,
});

// ── THE FIREBASE BOUNDARY ───────────────────────────────────────────────────────────────────────
/** What getAllPasswordStatus answers next: rows, or an Error to throw. @type {any} */
let _statuses = [];
let _statusReads = 0;
const stamp = (/** @type {number} */ ms) => ({ toMillis: () => ms });

mock.module('../firebase-client.js', {
    namedExports: {
        withClaimRetry: (/** @type {Function} */ fn) => fn(),
        getAllStaffContacts: async () => [],
        getAllPasswordStatus: async () => {
            _statusReads += 1;
            if (_statuses instanceof Error) throw _statuses;
            return _statuses;
        },
        saveStaffContact: async () => {}, deleteStaffContact: async () => {}, resetMemberPassword: async () => ({}),
        getResetRequests: async () => [], clearResetRequest: async () => {},
    },
});
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve(true) } });
mock.module('../select-sheet.js', { namedExports: { enhanceSelect: () => {} } });
mock.module('../overlay.js', { namedExports: {
    confirmDialog: async () => false, confirmWithOption: async () => ({ ok: false }), createLightbox: () => ({}),
} });

const { initAccountStatus } = await import('../operations-accounts.js');
const { signInMembers } = await import('../roster-data.js');

const WHO = signInMembers()[0].name;
const OWN   = [{ memberName: WHO, passwordSetAt: stamp(2000) }];
const RESET = [{ memberName: WHO, passwordSetAt: stamp(2000), resetAt: stamp(3000) }];

/** The password chip on the member's row. */
function chipOf(/** @type {string} */ name) {
    const row = els.accountStatusContent.querySelectorAll('.acct-row').find((/** @type {any} */ r) => r.dataset.member === name);
    assert.ok(row, 'premise: the member has a row');
    return row.querySelector('.acct-pw');
}

beforeEach(() => {
    els = { accountStatusContent: makeEl('div') };
    _statusReads = 0;
});

describe('Account status is read again on demand, so a reset member stops reading "Own"', () => {
    test('refresh reads the statuses again and redraws the row', async () => {
        _statuses = OWN;
        const card = await initAccountStatus();
        assert.match(chipOf(WHO).textContent, /Own/, 'premise: the load drew their own password');
        _statuses = RESET;                       // Set up accounts took the account back to the default
        await card.refresh();
        assert.equal(_statusReads, 2);
        assert.equal(chipOf(WHO).textContent, 'Default', 'the row still says "Own" after a run that reset them');
    });

    test('an open email form is left alone, and the next draw shows the new status', async () => {
        _statuses = OWN;
        const card = await initAccountStatus();
        const form = makeEl('div');
        form.className = 'email-set-form';
        els.accountStatusContent.querySelector('.acct-row').appendChild(form);
        _statuses = RESET;
        await card.refresh();
        assert.ok(els.accountStatusContent.querySelector('.email-set-form'), 'a redraw would throw away what the admin is typing');
        els.accountStatusContent.querySelector('select').value = '';
        await els.accountStatusContent.querySelector('select').fire('change');
        assert.equal(chipOf(WHO).textContent, 'Default');
    });

    test('a refresh that cannot read keeps the rows as they were, and throws nothing', async () => {
        _statuses = OWN;
        const card = await initAccountStatus();
        _statuses = new Error('offline');
        await card.refresh();
        assert.match(chipOf(WHO).textContent, /Own/);
    });

    test('after a failed load, the handle reaches the card a Try again draws', async () => {
        _statuses = new Error('offline');
        const card = await initAccountStatus();
        const retry = els.accountStatusContent.querySelector('.card-retry-btn');
        assert.ok(retry, 'premise: a failed load offers Try again');
        _statuses = OWN;
        await retry.fire('click');
        for (let i = 0; i < 10; i++) await Promise.resolve();
        assert.match(chipOf(WHO).textContent, /Own/, 'premise: the retry drew the card');
        _statuses = RESET;
        await card.refresh();
        assert.equal(chipOf(WHO).textContent, 'Default');
    });
});

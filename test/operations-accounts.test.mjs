// @lane unit
/**
 * operations-accounts.test.mjs — Operations → Account status and the reset-request queue (operations-accounts.js),
 * AS THE CARDS RUN THEM, with one member's row drawn by operations-account-row.js.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-accounts.test.mjs   (part of `test:unit`)
 *
 * ── WHAT THIS HOLDS ─────────────────────────────────────────────────────────────────────────────
 *
 *  - AN ANSWER IS NEVER SAID TO A ROW THAT HAS GONE (an audit, 16 Dec 2026). A Reset or a Remove whose answer landed
 *    while the grade filter hid the member wrote "Try again", "Reset ✓" or "Couldn't remove" onto a row no longer on
 *    the page; back on All grades the row was drawn plain, as if nothing had been pressed. The row module's ledger
 *    keeps the answer, every drawing of the row says it, and the note under the counts names whose is waiting.
 *  - WHAT IS STILL OUT IS DRAWN AS OUT (a slow-save audit, 14 Dec 2026): a redraw mid-reset draws "Resetting…", never
 *    a Reset ready for a second press; and the page's re-read does not redraw under a reset still on its way.
 *  - A CODE IS SHOWN ONCE and kept nowhere: it goes to the pop-up, never the row or the console.
 *  - THE RESET-REQUEST QUEUE: a reload asked for mid-load is queued with the strongest open it stood in for, each
 *    request's remedy is chosen from what the server knows of the account, and a queue that could not be read says
 *    "couldn't check" to the strip rather than nothing.
 *
 * Faked only at the edges: Firebase, the dialogs, the session and the two-tap timer. The DOM is a small fake of its
 * own, enough for the selectors the cards ask. The people are invented and served onto the roster
 * (test-fixtures/invented-members.mjs), so no failure here prints a colleague's name beside a reset nobody asked for.
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { domFrom, installDom } from './fake-dom.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';

// ── A DOM, just enough ──────────────────────────────────────────────────────────────────────────
/** Does one simple selector (`tag.a.b`, `:disabled`, `:not(.c)`, `:not([data-x])`) match? @param {any} el @param {string} sel */
function matches(el, sel) {
    const m = /^([a-z]*)((?:\.[\w-]+)*)(:disabled)?(?::not\(\.([\w-]+)\))?(?::not\(\[data-([\w-]+)\]\))?$/i.exec(sel.trim());
    if (!m) throw new Error(`the fake DOM cannot read the selector "${sel}"`);
    const [, tag, cls, dis, not, notData] = m;
    const have = String(el.className).split(/\s+/);
    if (tag && el.tag !== tag) return false;
    if (cls && !cls.split('.').filter(Boolean).every(c => have.includes(c))) return false;
    if (not && have.includes(not)) return false;
    if (notData && notData.replace(/-(\w)/g, (_, c) => c.toUpperCase()) in el.dataset) return false;
    return !dis || el.disabled === true;
}
/** @type {any} */ let root = null;
/** @param {string} [tag] @returns {any} */
function el(tag = 'div') {
    /** @type {any} */
    const e = {
        tag, id: '', className: '', dataset: {}, style: {}, disabled: false, hidden: false, value: '', type: '',
        attrs: /** @type {Record<string, string>} */ ({}), children: /** @type {any[]} */ ([]),
        listeners: /** @type {Record<string, Function[]>} */ ({}), _text: '', _parent: null,
        set textContent(v) { this._text = String(v); this.children = []; },
        get textContent() { return this._text + this.children.map((/** @type {any} */ c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
        set innerHTML(v) { this._text = String(v); this.children = []; },
        get innerHTML() { return this.textContent; },
        append(/** @type {any[]} */ ...kids) { for (const k of kids) if (k && typeof k === 'object') { k.remove?.(); k._parent = this; } this.children.push(...kids); },
        appendChild(/** @type {any} */ k) { this.append(k); return k; },
        remove() { if (this._parent) { this._parent.children = this._parent.children.filter((/** @type {any} */ c) => c !== this); this._parent = null; } },
        replaceWith(/** @type {any} */ n) { const s = this._parent.children; s[s.indexOf(this)] = n; n._parent = this._parent; this._parent = null; },
        contains(/** @type {any} */ n) { for (let x = n; x; x = x._parent) if (x === this) return true; return false; },
        closest(/** @type {string} */ sel) { for (let x = this; x; x = x._parent) if (matches(x, sel)) return x; return null; },
        get isConnected() { let x = this; while (x._parent) x = x._parent; return x === root; },
        after(/** @type {any} */ k) { k.remove?.(); const s = this._parent.children; s.splice(s.indexOf(this) + 1, 0, k); k._parent = this._parent; },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = String(v); },
        removeAttribute(/** @type {string} */ k) { delete this.attrs[k]; },
        getAttribute(/** @type {string} */ k) { return this.attrs[k] ?? null; },
        addEventListener(/** @type {string} */ ev, /** @type {Function} */ fn) { (this.listeners[ev] ||= []).push(fn); },
        fire(/** @type {string} */ ev) { return Promise.all((this.listeners[ev] || []).map(fn => fn({}))); },
        get ownerDocument() { return globalThis.document; },
        focus() {}, select() {},
        /** @param {string} sel */
        querySelectorAll(sel) {
            const parts = sel.split(',');
            /** @type {any[]} */ const out = [];
            (function walk(/** @type {any} */ n) {
                for (const c of n.children) { if (typeof c === 'string') continue; if (parts.some(p => matches(c, p))) out.push(c); walk(c); }
            })(this);
            return out;
        },
        /** @param {string} sel */
        querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
        classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    };
    return e;
}
/** @type {Record<string, any>} */ let byId = {};
globalThis.document = /** @type {any} */ ({
    getElementById: (/** @type {string} */ id) => byId[id] ?? null,
    createElement: (/** @type {string} */ tag) => el(tag),
    createTextNode: (/** @type {string} */ t) => t,
    activeElement: null, body: null,
});

// ── THE REST OF THE APP ─────────────────────────────────────────────────────────────────────────
/** A promise the test settles by hand. @returns {{ promise: Promise<any>, resolve: (v?: any) => void, reject: (e: any) => void }} */
function deferred() {
    /** @type {any} */ let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
/** @type {any[]} */ let contacts = [];
/** @type {any} */ let statuses = [];
let statusReads = 0;
/** What the next reset / removal / save does: a deferred to settle, or null to answer at once. @type {any} */
let resetNext = null, removeNext = null, saveNext = null, codeNext = null;
/** @type {any[]} */ let dialogs = [];
/** The questions asked, and the pop-ups that showed a code. @type {any[]} */ let asked = [], shown = [];
/** How the admin answers "Give X a one-time code?". Here, by default, with its second choice: the older Reset. */
const TO_RESET = Object.freeze({ confirmed: false, option: false, other: true }), GIVE = Object.freeze({ confirmed: true, option: false });
/** @type {any} */ let codeAnswer = TO_RESET;
const CODE = Object.freeze({ ok: true, code: 'J7KM-42PX-QT', expiresAt: '2026-12-28T09:05:00.000Z' });
/** What each write was GIVEN, in order: [call, ...args] — whose row a press writes for is the point. @type {any[][]} */
let written = [];
/** @type {any} */ let requestsNext = [];
let requestReads = 0;

mock.module('../firebase-client.js', { namedExports: {
    withClaimRetry: (/** @type {Function} */ fn) => fn(),
    getAllStaffContacts: async () => contacts,
    getAllPasswordStatus: async () => { statusReads += 1; if (statuses instanceof Error) throw statuses; return statuses; },
    saveStaffContact: (/** @type {any[]} */ ...a) => { written.push(['save', ...a]); return saveNext ? saveNext.promise : Promise.resolve(); },
    deleteStaffContact: (/** @type {any[]} */ ...a) => { written.push(['remove', ...a]); return removeNext ? removeNext.promise : Promise.resolve(); },
    resetMemberPassword: (/** @type {any[]} */ ...a) => { written.push(['reset', ...a]);
        return resetNext ? resetNext.promise : Promise.resolve({ revoked: true, notified: true }); },
    issueRecoveryCode: (/** @type {any[]} */ ...a) => { written.push(['code', ...a]); return codeNext ? codeNext.promise : Promise.resolve({ ...CODE }); },
    getResetRequests: async () => { requestReads += 1; const r = typeof requestsNext === 'function' ? requestsNext() : requestsNext; if (r instanceof Error) throw r; return r; },
    clearResetRequest: async () => {},
} });
mock.module('../select-sheet.js', { namedExports: { enhanceSelect: () => {} } });
mock.module('../overlay.js', { namedExports: {
    confirmDialog: async (/** @type {any} */ o) => { dialogs.push(o); return true; },
    // The code's question carries `other` (the older Reset); the Reset's own question does not.
    confirmWithOption: async (/** @type {any} */ o) => { asked.push(o); return o.other ? codeAnswer : { confirmed: true, option: false }; },
    createLightbox: (/** @type {any} */ o) => ({ open: () => { shown.push(o); } }), arriving: () => {},
} });
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve() } });
mock.module('../two-tap.js', { namedExports: { twoTap: () => true, disarmConfirm: () => {}, focusStillWith: () => true } });
mock.module('../slow-save.js', { namedExports: { withSlowSaveNotice: (/** @type {Promise<any>} */ p) => p } });
// Another card's module: only its failure panel and its clock words are borrowed.
/** Each redraw: the rows the card held when it asked, and when it put the reader back. @type {number[][]} */
const _place = [];
mock.module('../operations-reports.js', { namedExports: {
    // The real one's message and "Try again" (operations-reports.test.mjs holds its focus rules).
    cardLoadError: (/** @type {any} */ content, /** @type {string} */ msg, /** @type {() => void} */ retry) => {
        content.textContent = msg;
        const btn = document.createElement('button'); btn.className = 'card-retry-btn'; btn.addEventListener('click', retry);
        content.append(btn);
    },
    relativeTime: () => '5 minutes ago',
    // The real one is operations-reports.test.mjs's; what this card must do is ask before it empties and put back after.
    keepPlace: (/** @type {any} */ list) => { const rows = list.children.length; return () => { _place.push([rows, list.children.length]); }; },
} });

// Three invented colleagues, on the roster before the cards read it: two CEAs and a CES.
const { teamMembers } = await import('../roster-data.js');
/** Whose row the tests press, somebody of the same grade, and somebody the CES filter lists and WHO's grade does not. */
const WHO = 'A. Haexample', SAME_GRADE = 'B. Toexample', NEXT = 'S. Siexample';
const OTHER_GRADE = 'CES';
serveInventedRows(teamMembers, [inventedRow({ name: WHO }), inventedRow({ name: SAME_GRADE, currentWeek: 2 }),
    inventedRow({ name: NEXT, role: 'CES', rosterType: 'ces' })]);
const { workHeld, _resetUnsavedWorkForTest } = await import('../unsaved-work.js');
const { initAccountStatus, createResetRequests } = await import('../operations-accounts.js');
const require = createRequire(import.meta.url);
const { createRowLedger, buildAccountRow, paintCode } = await import('../operations-account-row.js');

const EMAIL = 'someone@chilternrailways.co.uk';
const stamp = (/** @type {number} */ ms) => ({ toMillis: () => ms });
/** WHO on their own password; then reset to the surname default (Set up accounts, or a Reset, stamps `resetAt`). */
const OWN = [{ memberName: WHO, passwordSetAt: stamp(2000) }];
const RESET = [{ memberName: WHO, passwordSetAt: stamp(2000), resetAt: stamp(3000) }];

/** Let the card's promise chains settle. */
async function drain() { for (let i = 0; i < 20; i++) await Promise.resolve(); }
/** WHO's row as the list holds it now. @returns {any} */
const rowOf = (/** @type {string} */ name = WHO) => root.querySelectorAll('.acct-row').find((/** @type {any} */ r) => r.dataset.member === name) ?? null;
/** Choose a grade in the filter, as the admin would. @param {string} grade */
async function chooseGrade(grade) { const s = root.querySelector('select'); s.value = grade; await s.fire('change'); }
/** The note under the counts. @returns {any} */
const note = () => root.querySelector('.acct-parked-note');

beforeEach(() => {
    root = el('div');
    byId = { accountStatusContent: root };
    contacts = [{ memberName: WHO, workEmail: EMAIL }];
    statuses = [];
    statusReads = 0;
    resetNext = null; removeNext = null; saveNext = null; codeNext = null;
    dialogs = []; asked = []; shown = []; codeAnswer = TO_RESET;
    written = [];
    assert.ok(OTHER_GRADE, 'premise: some grade does not list the member');
});

describe('an answer that lands while the grade filter hides the member is said when their row is back', () => {
    test('a Reset whose connection dropped: "Try again" on their row, and the note names them meanwhile', async () => {
        await initAccountStatus();
        resetNext = deferred();
        const pressed = rowOf().querySelector('.btn-acct-code').fire('click');
        await drain();
        assert.equal(rowOf().querySelector('.btn-acct-code').textContent, 'Resetting…', 'premise: the reset is out');
        await chooseGrade(OTHER_GRADE);
        assert.equal(rowOf(), null, 'premise: the filter hides them');
        resetNext.reject(new TypeError('Failed to fetch'));
        await pressed; await drain();
        assert.equal(note().hidden, false, 'nothing on the page said an answer had come');
        assert.match(note().textContent, new RegExp(`The answer for ${WHO.replace('.', '\\.')} is waiting on their row\\. Choose All grades to see it\\.`));
        assert.equal(dialogs.at(-1)?.title, 'Couldn’t confirm the reset', 'the dialog said it may have gone through');
        await chooseGrade('');
        const btn = rowOf().querySelector('.btn-acct-code');
        assert.equal(btn.textContent, 'Try again', 'the row was drawn plain, as if nothing had been pressed');
        assert.equal(btn.disabled, false);
        assert.match(btn.getAttribute('aria-label'), /^Try again: reset /);
        assert.equal(note().hidden, true, 'seen now: the note has nothing waiting');
    });

    test('a Reset that landed: "Reset ✓" on their row when it is back', async () => {
        await initAccountStatus();
        resetNext = deferred();
        const pressed = rowOf().querySelector('.btn-acct-code').fire('click');
        await drain();
        await chooseGrade(OTHER_GRADE);
        resetNext.resolve({ revoked: true, notified: true });
        await pressed; await drain();
        assert.match(note().textContent, /is waiting on their row/);
        await chooseGrade('');
        assert.equal(rowOf().querySelector('.btn-acct-code').textContent, 'Reset ✓');
        assert.deepEqual(written, [['reset', WHO, { lostDevice: false }]], 'the reset was sent for somebody else, or asked for a lost phone');
        // …and it stays through a later redraw, until the button is next pressed.
        await chooseGrade('');
        assert.equal(rowOf().querySelector('.btn-acct-code').textContent, 'Reset ✓');
        // What the server could not do is traced in the console, which the next person at a shared PC can open: no name.
        /** @type {any[]} */ const traced = [], warn = console.warn;
        console.warn = (...a) => { traced.push(a); };
        resetNext = deferred();
        resetNext.resolve({ revoked: true, notified: false });
        await rowOf().querySelector('.btn-acct-code').fire('click').finally(() => { console.warn = warn; });
        assert.equal(traced.length, 1);
        assert.equal(JSON.stringify(traced).includes(WHO), false);
    });

    test('a Remove that failed: its line on their row when it is back, and the Remove still off for an unknown outcome', async () => {
        await initAccountStatus();
        removeNext = deferred();
        const pressed = rowOf().querySelector('.email-set-btn--remove').fire('click');
        await drain();
        assert.equal(rowOf().querySelector('.email-set-btn--remove').textContent, 'Removing…', 'premise: the removal is out');
        assert.ok(workHeld().some(w => w.name === 'a work email being removed' && w.state === 'saving'), 'a menu link would leave mid-Remove without asking, and its failure go unseen');
        await chooseGrade(OTHER_GRADE);
        removeNext.reject(Object.assign(new Error('signed out'), { code: 'auth/signed-out-during-request' }));
        await pressed; await drain();
        assert.match(note().textContent, /is waiting on their row/);
        await chooseGrade('');
        const lines = rowOf().querySelectorAll('.email-set-error');
        assert.equal(lines.length, 1, 'the failed removal was said nowhere');
        assert.equal(lines[0].getAttribute('role'), 'alert');
        assert.equal(rowOf().querySelector('.email-set-btn--remove').disabled, true, 'an unknown outcome stays off (AUTH_AND_SESSIONS 21/22)');
    });

    test('a Remove that failed with the row on the page says it there, once, and a second press takes the line away', async () => {
        await initAccountStatus();
        removeNext = deferred();
        const pressed = rowOf().querySelector('.email-set-btn--remove').fire('click');
        await drain();
        removeNext.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));
        await pressed; await drain();
        assert.equal(rowOf().querySelectorAll('.email-set-error').length, 1);
        assert.match(rowOf().querySelector('.email-set-error').textContent, /^Couldn’t remove/);
        assert.equal(note().hidden, true, 'said on the row, so nothing is waiting');
        removeNext = deferred();
        const again = rowOf().querySelector('.email-set-btn--remove').fire('click');
        await drain();
        assert.equal(rowOf().querySelectorAll('.email-set-error').length, 0, 'the old line stood beside a removal under way');
        removeNext.resolve();
        await again; await drain();
        assert.equal(rowOf().querySelector('.email-set-btn--remove'), null, 'premise: removed');
        assert.deepEqual(written, [['remove', WHO], ['remove', WHO]], 'the address removed was another member\'s');
    });

    test('a Reset pressed again takes away what the last one said', async () => {
        await initAccountStatus();
        resetNext = deferred();
        let pressed = rowOf().querySelector('.btn-acct-code').fire('click');
        await drain();
        resetNext.reject(new TypeError('Failed to fetch'));
        await pressed; await drain();
        assert.equal(rowOf().querySelector('.btn-acct-code').textContent, 'Try again');
        resetNext = deferred();
        pressed = rowOf().querySelector('.btn-acct-code').fire('click');
        await drain();
        assert.equal(rowOf().querySelector('.btn-acct-code').textContent, 'Resetting…');
        await chooseGrade('');
        assert.equal(rowOf().querySelector('.btn-acct-code').textContent, 'Resetting…', 'a redraw mid-reset drew a Reset ready to press');
        assert.equal(rowOf().querySelector('.btn-acct-code').disabled, true);
        resetNext.resolve({ revoked: true, notified: true });
        await pressed; await drain();
        assert.equal(rowOf().querySelector('.btn-acct-code').textContent, 'Reset ✓');
    });
});

describe('the page\'s re-read waits for what is still out', () => {
    test('a refresh during a reset does not redraw under it; the next draw shows the new map', async () => {
        statuses = OWN;
        const card = await initAccountStatus();
        resetNext = deferred();
        const pressed = rowOf().querySelector('.btn-acct-code').fire('click');
        await drain();
        const before = rowOf();
        statuses = RESET;
        await card.refresh();
        assert.equal(rowOf(), before, 'the list was redrawn under a reset still being sent');
        assert.ok(workHeld().some(w => w.name === 'a password reset' && w.state === 'server'), 'its answer is on this card alone: an update\'s reload waits for it');
        assert.match(rowOf().querySelector('.acct-pw').textContent, /Own/);
        resetNext.resolve({ revoked: true, notified: true });
        await pressed; await drain();
        assert.equal(rowOf().querySelector('.acct-pw').textContent, 'Default password');
        assert.ok(!workHeld().some(w => w.name === 'a password reset'), 'answered, it holds nothing');
        _place.length = 0;
        await card.refresh();
        assert.ok(_place.length === 1 && _place[0][0] === _place[0][1] && _place[0][0] > 0, 'a redraw on return to the tab puts the reader back');
    });

    test('a Remove whose outcome is unknown does not stop every later re-read', async () => {
        statuses = OWN;
        const card = await initAccountStatus();
        removeNext = deferred();
        const pressed = rowOf().querySelector('.email-set-btn--remove').fire('click');
        await drain();
        removeNext.reject(Object.assign(new Error('signed out'), { code: 'auth/signed-out-during-request' }));
        await pressed; await drain();
        assert.equal(rowOf().querySelector('.email-set-btn--remove').disabled, true, 'premise: the Remove stays off');
        statuses = RESET;
        await card.refresh();
        assert.equal(rowOf().querySelector('.acct-pw').textContent, 'Default password', 'a disabled button was read as "something is out", for good');
        assert.equal(rowOf().querySelector('.email-set-btn--remove').disabled, true, 'and the redraw kept it off, with its line');
        assert.equal(rowOf().querySelectorAll('.email-set-error').length, 1);
    });

    test('a saved email supersedes a removal that failed', async () => {
        await initAccountStatus();
        removeNext = deferred();
        const pressed = rowOf().querySelector('.email-set-btn--remove').fire('click');
        await drain();
        removeNext.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));
        await pressed; await drain();
        assert.equal(rowOf().querySelectorAll('.email-set-error').length, 1, 'premise');
        await rowOf().querySelector('.email-set-btn').fire('click');                 // Edit
        const form = rowOf().querySelector('.email-set-form');
        form.querySelector('input').value = EMAIL;
        await form.querySelector('.email-set-save').fire('click');
        await drain();
        assert.equal(rowOf().querySelectorAll('.email-set-error').length, 0, 'an old "Couldn’t remove" stood under the address just saved');
    });
});

// ACCOUNT STATUS, READ AGAIN AFTER A RUN (5 Dec 2026). The card read the password statuses once, at load. Set up
// accounts can take an account back to the surname default (`setupRosterAuth` stamps `resetAt`), and the row went on
// saying "✓ Own" beside a run result that said the member had been reset, until the page was reloaded.
// `initAccountStatus` returns `refresh`, which the page calls through `onRun` (operations-account-setup.js) and on a
// return to the tab.
describe('Account status is read again on demand, so a reset member stops reading "Own"', () => {
    const chip = () => rowOf().querySelector('.acct-pw').textContent.replace(/ password$/, '');

    test('refresh reads the statuses again and redraws the row; one that cannot read keeps the rows and throws nothing', async () => {
        statuses = OWN;
        const card = await initAccountStatus();
        assert.match(chip(), /Own/, 'premise: the load drew their own password');
        statuses = new Error('offline');
        await card.refresh();
        assert.match(chip(), /Own/, 'a failed re-read emptied the rows');
        statuses = RESET;                        // Set up accounts took the account back to the default
        await card.refresh();
        assert.equal(statusReads, 3);
        assert.equal(chip(), 'Default', 'the row still says "Own" after a run that reset them');
    });

    test('an open email form is left alone, and the next draw shows the new status — carrying the form across', async () => {
        statuses = OWN;
        const card = await initAccountStatus();
        await rowOf().querySelector('.email-set-btn').fire('click');
        rowOf().querySelector('.email-set-form').querySelector('input').value = 'half.typed@chilternrailways.co.uk';
        statuses = RESET;
        await card.refresh();
        assert.equal(rowOf().querySelector('.email-set-form')?.querySelector('input').value, 'half.typed@chilternrailways.co.uk', 'a redraw threw away what the admin is typing');
        assert.match(chip(), /Own/, 'the list was redrawn under an open form');
        await chooseGrade('');
        assert.equal(chip(), 'Default');
        // …and that filter redraw carries the open form across, rather than dropping it (slow-save audit, 14 Dec 2026).
        assert.equal(root.querySelectorAll('.email-set-form').length, 1, 'the redraw dropped (or doubled) the open form');
    });

    // It read the passwords again and not the emails, and a re-read that met an open form was never drawn at all.
    test('a work email saved elsewhere is drawn too — at once, or as the last open form closes', async () => {
        const card = await initAccountStatus();
        contacts = [{ memberName: WHO, workEmail: 'moved.on@chilternrailways.co.uk' }];
        await card.refresh();
        assert.match(root.textContent, /moved\.on@/, 'the row kept the address the page opened with');
        const editor = rowOf().querySelector('.email-set-btn');
        await editor.fire('click');
        contacts = [{ memberName: WHO, workEmail: 'again@chilternrailways.co.uk' }];
        await card.refresh();
        assert.doesNotMatch(root.textContent, /again@/, 'premise: nothing is redrawn under an open form');
        await editor.fire('click');   // Cancel
        await new Promise(r => setTimeout(r, 1));
        assert.match(root.textContent, /again@/, 'what was read meanwhile never reached the page');
    });

    test('an address saved while the re-read was out is not put back to the old one', async () => {
        const card = await initAccountStatus();
        const old = deferred(), asked = contacts;
        contacts = /** @type {any} */ (old.promise);
        const reading = card.refresh();
        await drain();
        await rowOf().querySelector('.email-set-btn').fire('click');
        rowOf().querySelector('.email-set-form').querySelector('input').value = 'brand.new@chilternrailways.co.uk';
        await rowOf().querySelector('.email-set-save').fire('click');
        await drain();
        old.resolve(asked);   // read before the save landed
        await reading; await drain();
        assert.match(root.textContent, /brand\.new@/, 'the page went back to the address the save had replaced');
    });

    test('after a failed load, the handle reaches the card a Try again draws', async () => {
        statuses = new Error('offline');
        const said = [], error = console.error; console.error = (...a) => { said.push(a); };
        const card = await initAccountStatus().finally(() => { console.error = error; });
        assert.equal(said[0]?.[1], statuses, 'the fault itself is in the console: the card blames the connection whatever it was');
        const retry = root.querySelector('.card-retry-btn');
        assert.ok(retry, 'premise: a failed load offers Try again');
        statuses = OWN;
        await retry.fire('click');
        await drain();
        assert.match(chip(), /Own/, 'premise: the retry drew the card');
        statuses = RESET;
        await card.refresh();
        assert.equal(chip(), 'Default');
    });
});

// A FAILED EMAIL SAVE IS KEPT UNTIL THE ADMIN LETS IT GO (an outside review of v29.64, 17 Dec 2026). Saved on a dropped
// connection, hidden by the grade filter, failed while hidden — and then opening ANOTHER colleague's editor threw the
// form away, address and failure, so back on All grades nothing said it had not saved. Only Cancel, Escape or a save that
// lands closes a form whose save failed; anything else leaves it, shown or parked.
describe('an email form whose save failed', () => {
    const refuse = () => saveNext.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));
    /** Open WHO's form, type, and press Save, leaving the save out. */
    async function saveOut() {
        await rowOf().querySelector('.email-set-btn').fire('click');
        const form = rowOf().querySelector('.email-set-form');
        form.querySelector('input').value = 'new.address@chilternrailways.co.uk';
        saveNext = deferred();
        const pressed = form.querySelector('.email-set-save').fire('click');
        await drain();
        assert.equal(form.dataset.state, 'saving', 'premise: the save is out');
        return { form, pressed };
    }

    test('the review\'s steps: hidden by the filter, failed while hidden, then another editor opened — it is still there on All grades', async () => {
        await initAccountStatus();
        const { form, pressed } = await saveOut();
        await chooseGrade(OTHER_GRADE);
        assert.equal(rowOf(), null, 'premise: the filter hides them');
        refuse(); await pressed; await drain();
        assert.equal(form.dataset.state, 'failed');
        assert.equal(note().hidden, false);
        assert.equal(note().textContent, `The email address for ${WHO} wasn’t saved. Choose All grades to review it.`);
        await rowOf(NEXT).querySelector('.email-set-btn').fire('click');           // another colleague's editor
        assert.ok(rowOf(NEXT).querySelector('.email-set-form'), 'premise: the other editor opened');
        assert.equal(note().textContent, `The email address for ${WHO} wasn’t saved. Choose All grades to review it.`, 'the note went with the form');
        await chooseGrade('');
        const back = rowOf().querySelector('.email-set-form');
        assert.ok(back, 'opening another editor threw the failed form away');
        assert.equal(back.querySelector('input').value, 'new.address@chilternrailways.co.uk');
        assert.match(back.querySelector('.email-set-error').textContent, /^⚠ Couldn’t save/);
        assert.equal(note().hidden, true);
    });

    test('shown, it stays open beside another colleague\'s form, and closes on its own Cancel', async () => {
        await initAccountStatus();
        const { form, pressed } = await saveOut();
        refuse(); await pressed; await drain();
        const other = SAME_GRADE;
        await rowOf(other).querySelector('.email-set-btn').fire('click');
        assert.ok(form.isConnected, 'opening another form closed it');
        assert.equal(rowOf().querySelector('.email-set-btn').textContent, 'Cancel');
        await rowOf().querySelector('.email-set-btn').fire('click');                // Cancel: the admin's own word
        assert.equal(rowOf().querySelector('.email-set-form'), null, 'Cancel did not close it');
        assert.ok(rowOf(other).querySelector('.email-set-form'), 'and the other form is left alone');
    });

    test('an address half typed is not thrown away because another colleague\'s form was opened; one left as it was goes', async () => {
        await initAccountStatus();
        const other = SAME_GRADE;
        const open = (/** @type {any} */ who) => rowOf(who).querySelector('.email-set-btn').fire('click');
        await open(WHO);
        await open(other);
        assert.equal(rowOf().querySelector('.email-set-form'), null, 'premise: nothing was typed in it');
        rowOf(other).querySelector('.email-set-form').querySelector('input').value = 'half.typed@chilternrailways.co.uk';
        await open(WHO);
        assert.equal(rowOf(other).querySelector('.email-set-form')?.querySelector('input').value, 'half.typed@chilternrailways.co.uk');
        assert.ok(rowOf().querySelector('.email-set-form'));
        // …nor where the grade filter hides it.
        await chooseGrade(OTHER_GRADE);
        await open(NEXT);
        await chooseGrade('');
        assert.equal(rowOf(other).querySelector('.email-set-form')?.querySelector('input').value, 'half.typed@chilternrailways.co.uk');
    });

    // AN UNKNOWN OUTCOME IS NOT A FAILURE (an outside review of v29.65, 17 Dec 2026): signed out while the save was out,
    // the note said "wasn't saved" while the row, rightly, said "signed out before this save was confirmed".
    test('signed out mid-save: the note says it could not be confirmed — never "wasn\'t saved" — and Save stays off', async () => {
        await initAccountStatus();
        const { form, pressed } = await saveOut();
        await chooseGrade(OTHER_GRADE);
        saveNext.reject(Object.assign(new Error('signed out'), { code: 'auth/signed-out-during-request' }));
        await pressed; await drain();
        assert.equal(form.dataset.state, 'unconfirmed');
        assert.equal(note().textContent, `We couldn’t confirm whether the email address for ${WHO} was saved. Choose All grades to review it.`);
        await chooseGrade('');
        const back = rowOf().querySelector('.email-set-form');
        assert.ok(back, 'the form whose outcome is unknown was thrown away');
        assert.match(back.querySelector('.email-set-error').textContent, /^⚠ You were signed out before this save was confirmed/);
        assert.equal(back.querySelector('.email-set-save').disabled, true, 'a second save of an unknown one would be refused');
        await rowOf(SAME_GRADE).querySelector('.email-set-btn').fire('click');
        assert.ok(back.isConnected, 'opening another editor closed it');
    });

    test('tried again and saved, it closes like any other', async () => {
        await initAccountStatus();
        const { form, pressed } = await saveOut();
        refuse(); await pressed; await drain();
        saveNext = null;
        await form.querySelector('.email-set-save').fire('click');
        await drain();
        assert.equal(rowOf().querySelector('.email-set-form'), null);
        assert.deepEqual(written.at(-1), ['save', WHO, 'new.address@chilternrailways.co.uk'], 'saved against another member, or not as typed');
    });
});

// THE CARD REPORTS WHAT LEAVING WOULD LOSE (unsaved-work.js; an outside audit of v29.65, 17 Dec 2026). The page's list
// was kept by hand and this card was never on it: a refused address survived another editor opening, then the drawer's
// Calendar link lost it without a word. The card now reports its forms, and the page's one question asks.
describe('what leaving the page would lose — the card reports its own forms', () => {
    const mine = () => workHeld().find(w => w.name === 'a work email')?.state ?? null;
    test('nothing open; a form opened and left as it was; typed into; saving; refused; cancelled', async () => {
        _resetUnsavedWorkForTest();
        await initAccountStatus();
        assert.equal(mine(), null, 'nothing open, yet something to lose');
        await rowOf().querySelector('.email-set-btn').fire('click');
        const form = rowOf().querySelector('.email-set-form');
        assert.equal(mine(), null, 'a form opened on the stored address, untouched, was reported as work');
        form.querySelector('input').value = 'someone.else@chilternrailways.co.uk';
        assert.equal(mine(), 'editing', 'a typed address that differs from the stored one was not reported');
        saveNext = deferred();
        const pressed = form.querySelector('.email-set-save').fire('click');
        await drain();
        assert.equal(mine(), 'saving');
        await chooseGrade(OTHER_GRADE);
        assert.equal(mine(), 'saving', 'a form the filter parked is still work');
        saveNext.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));
        await pressed; await drain();
        assert.equal(mine(), 'failed', 'a refused address, parked, was not reported — the drawer would lose it');
        await chooseGrade('');
        await rowOf().querySelector('.email-set-btn').fire('click');   // Cancel: the admin's own word
        assert.equal(mine(), null, 'a cancelled form was still reported');
    });
    test('an unconfirmed save is reported as such', async () => {
        _resetUnsavedWorkForTest();
        await initAccountStatus();
        await rowOf().querySelector('.email-set-btn').fire('click');
        const form = rowOf().querySelector('.email-set-form');
        form.querySelector('input').value = 'someone.else@chilternrailways.co.uk';
        saveNext = deferred();
        const pressed = form.querySelector('.email-set-save').fire('click');
        await drain();
        saveNext.reject(Object.assign(new Error('signed out'), { code: 'auth/signed-out-during-request' }));
        await pressed; await drain();
        assert.equal(mine(), 'unconfirmed');
    });
});

// GIVE A CODE (owner, 26 Dec 2026), through the row's own button. The code is the only copy there is: it goes to the pop-up
// and nowhere else, and each answer lands on the member it was asked for.
describe('Give a code', () => {
    beforeEach(() => { codeAnswer = GIVE; globalThis.document.body = /** @type {any} */ (el('body')); });
    afterEach(() => { globalThis.document.body = /** @type {any} */ (null); });
    const btn = () => rowOf().querySelector('.btn-acct-code');
    const press = () => btn().fire('click');
    const wellOf = (/** @type {any} */ box) => box.content.querySelector('.give-code-value');

    test('it is asked for the member on the row, shown once, and said on the row; the page checks its other card again', async () => {
        let told = 0;
        statuses = OWN;
        await initAccountStatus({ onRequestAnswered: () => { told += 1; } });
        assert.equal(btn().textContent, 'Give a code');
        codeNext = deferred();
        const pressed = press();
        await drain();
        assert.equal(btn().textContent, 'Making a code…');
        assert.equal(btn().disabled, true, 'a second press would replace the code being read out');
        assert.ok(workHeld().some(w => w.name === 'a one-time code' && w.state === 'server'), 'an update\'s reload would throw the code away');
        codeNext.resolve({ ...CODE });
        await pressed; await drain();
        assert.match(asked[0].title, new RegExp(`Give ${WHO.replace('.', '\\.')} a one-time code\\?`));
        assert.deepEqual(written, [['code', WHO, { lostDevice: false }]]);
        assert.equal(shown.length, 1);
        assert.equal(wellOf(shown[0]).textContent, CODE.code);
        assert.equal(btn().textContent, 'Code given ✓');
        assert.equal(told, 1, 'the code clears the member\'s request, so the queue is read again');
        assert.equal(dialogs.length, 0, 'the pop-up says it all');
        assert.ok(!workHeld().some(w => w.name === 'a one-time code'));
        assert.equal(root.textContent.includes(CODE.code), false, 'the code was written into the page');
    });

    test('the lost-phone box reaches the server; Cancel sends nothing', async () => {
        await initAccountStatus();
        codeAnswer = { confirmed: false, option: false };
        await press(); await drain();
        assert.deepEqual(written, []);
        assert.equal(btn().textContent, 'Give a code');
        codeAnswer = { confirmed: true, option: true };
        await press(); await drain();
        assert.deepEqual(written, [['code', WHO, { lostDevice: true }]]);
    });

    test('a Reset answers a request too, so the queue is read again; one that failed does not', async () => {
        let told = 0;
        await initAccountStatus({ onRequestAnswered: () => { told += 1; } });
        codeAnswer = TO_RESET;
        resetNext = deferred(); resetNext.reject(new TypeError('Failed to fetch'));
        const warn = console.warn; console.warn = () => {};
        try { await press(); await drain(); } finally { console.warn = warn; }
        assert.equal(told, 0);
        resetNext = null;
        await press(); await drain();
        assert.equal(told, 1, 'their request stayed on the card after the reset it asked for');
    });

    // The account is shut out before the code is made, so a failure after that leaves "Own" untrue.
    test('a lost phone\'s code that failed half way reads the row again; an ordinary one has nothing to read', async () => {
        const warn = console.warn; console.warn = () => {};
        try {
            for (const [option, reads] of /** @type {Array<[boolean, number]>} */ ([[false, 0], [true, 1]])) {
                statuses = OWN;
                await initAccountStatus();
                const before = statusReads;
                codeAnswer = { confirmed: true, option };
                codeNext = deferred(); codeNext.reject(new Error('Server responded 503: {"error":"The code could not be saved."}'));
                statuses = RESET;
                await press(); await drain();
                assert.equal(statusReads - before, reads);
                assert.equal(/Own/.test(rowOf().querySelector('.acct-pw').textContent), !option);
                assert.equal(btn().textContent, 'Try again');
            }
        } finally { console.warn = warn; }
    });

    test('a failure is told in words, and Try again gives a CODE; after a failed Reset it goes back to the Reset', async () => {
        /** @type {any[]} */ const traced = [], warn = console.warn;
        console.warn = (...a) => { traced.push(a); };
        try {
            await initAccountStatus();
            codeNext = deferred(); codeNext.reject(new TypeError('Failed to fetch'));
            await press(); await drain();
            assert.equal(btn().textContent, 'Try again');
            assert.match(btn().getAttribute('aria-label'), /give .* a code/);
            assert.equal(dialogs.at(-1).title, 'Couldn’t get the code');
            // An answer with no code in it shows no empty pop-up.
            codeNext = deferred(); codeNext.resolve({ ok: true });
            await press(); await drain();
            assert.equal(shown.length, 0);
            assert.equal(btn().textContent, 'Try again');
            codeAnswer = TO_RESET;
            resetNext = deferred(); resetNext.reject(new TypeError('Failed to fetch'));
            await press(); await drain();
            assert.match(btn().getAttribute('aria-label'), /^Try again: reset /);
            asked = []; resetNext = null;
            await press(); await drain();
            assert.equal(asked.length, 1);
            assert.equal(asked[0].title, 'Reset password?', 'Try again asked about a code nobody had chosen');
            assert.equal(btn().textContent, 'Reset ✓');
        } finally { console.warn = warn; }
        assert.equal(JSON.stringify(traced).includes(WHO), false, 'no name in the console of a shared PC');
    });

    test('an answer that lands while the filter hides them is shown at once, and said on their row when it is back', async () => {
        await initAccountStatus();
        codeNext = deferred();
        const pressed = press();
        await drain();
        await chooseGrade(OTHER_GRADE);
        codeNext.resolve({ ...CODE });
        await pressed; await drain();
        assert.equal(shown.length, 1, 'the only copy of the code was lost with the row');
        assert.match(note().textContent, /is waiting on their row/);
        await chooseGrade('');
        assert.equal(btn().textContent, 'Code given ✓');
    });

    test('a status re-read that fails leaves the row saying the code was given', async () => {
        await initAccountStatus();
        statuses = new Error('offline');
        const warn = console.warn; console.warn = () => {};
        try { await press(); await drain(); } finally { console.warn = warn; }
        assert.equal(btn().textContent, 'Code given ✓', '"Try again" here would replace a code just read out');
    });
});

describe('one row, drawn from the ledger alone (operations-account-row.js)', () => {
    /** @param {ReturnType<typeof createRowLedger>} ledger @param {string|undefined} email */
    const draw = (ledger, email = EMAIL) => buildAccountRow({ name: 'A. Test' }, {
        ownPassword: false, email, ledger, onCode: () => {}, onEmail: () => {}, onRemove: () => {},
    });

    test('busy draws busy; the last answer draws until it is superseded; a name always leads with the words', () => {
        const ledger = createRowLedger();
        ledger.setBusy('A. Test', 'reset', true);
        ledger.setBusy('A. Test', 'remove', true);
        let row = draw(ledger);
        assert.equal(row.querySelector('.btn-acct-code').textContent, 'Resetting…');
        assert.equal(row.querySelector('.btn-acct-code').disabled, true);
        assert.equal(row.querySelector('.email-set-btn--remove').textContent, 'Removing…');
        ledger.setBusy('A. Test', 'reset', false);
        ledger.setBusy('A. Test', 'remove', false);
        assert.equal(ledger.anyBusy(), false);
        ledger.setSaid('A. Test', { reset: 'done', removeError: 'Couldn’t remove — x', removeUnknown: true, unseen: true });
        assert.deepEqual(ledger.unseen(), ['A. Test']);
        row = draw(ledger);
        assert.deepEqual(ledger.unseen(), [], 'drawing it is seeing it');
        assert.equal(row.querySelector('.btn-acct-code').textContent, 'Reset ✓');
        assert.equal(row.querySelector('.email-set-btn--remove').disabled, true);
        assert.equal(row.querySelector('.email-set-error').textContent, 'Couldn’t remove — x');
        assert.equal(row.querySelector('.btn-acct-code').getAttribute('aria-label'), 'Reset done for A. Test — select to give them a code');
        ledger.setSaid('A. Test', { reset: undefined, removeError: undefined, removeUnknown: undefined });
        row = draw(ledger);
        assert.equal(row.querySelector('.btn-acct-code').textContent, 'Give a code');
        assert.equal(row.querySelectorAll('.email-set-error').length, 0);
        assert.equal(row.querySelector('.email-set-btn--remove').disabled, false);
    });

    test('a row holding something under way, or an answer, is open; the admin\'s own closing stands until the next one', () => {
        const ledger = createRowLedger();
        assert.equal(ledger.isOpen('A. Test'), false);
        ledger.setBusy('A. Test', 'code', true);
        assert.equal(ledger.isOpen('A. Test'), true);
        ledger.setOpen('A. Test', false);
        ledger.setBusy('A. Test', 'code', false);
        assert.equal(ledger.isOpen('A. Test'), false);
        ledger.setSaid('A. Test', { code: 'done' });
        assert.equal(ledger.isOpen('A. Test'), true, 'an answer in a closed row is said to nobody');
        assert.equal(/** @type {any} */ (draw(ledger).querySelector('.acct-fold')).open, true);
    });

    test('paintCode puts the ledger on a button already drawn', () => {
        const ledger = createRowLedger();
        const btn = /** @type {any} */ (el('button'));
        ledger.setSaid('A. Test', { reset: 'retry' });
        paintCode(btn, 'A. Test', ledger);
        assert.equal(btn.textContent, 'Try again');
        assert.equal(btn.getAttribute('aria-label'), 'Try again: reset A. Test’s password');
    });
});

// ── THE RESET-REQUEST QUEUE ─────────────────────────────────────────────────────────────────────
describe('the reset-request queue', () => {
    /** @type {any} */ let content, chip;
    /** @type {Array<[string, number]>} */ let reported;
    /** @type {string[]} */ let unchecked;
    /** @type {boolean[]} */ let opened;
    beforeEach(() => {
        content = el('div'); chip = el('span');
        byId = { resetRequestsContent: content, resetRequestsCountChip: chip };
        reported = []; unchecked = []; opened = []; requestReads = 0;
    });
    const make = () => createResetRequests({
        attention: { report: (item, n) => reported.push([item, n]), unchecked: (item) => unchecked.push(item) },
        card: { setOpen: (o) => opened.push(o) },
    });

    // WHAT A REQUEST NEEDS FIRST IS THE LOGIN CHECK'S ANSWER, AS IT IS NOW (2 Jan 2027). The request kept its own, from when they asked: “run Set up
    // accounts” stood after it had been run, and “Give a code” where a code is refused. The states are the SERVER'S here, not a copy of them.
    test('each request says what its account needs first: a code only where one would be given, and nothing is guessed', async () => {
        const { accountState } = require('../functions/member-identity.js'), { summariseAccountGaps } = require('../functions/account-rules.js');
        const at = (/** @type {string} */ name) => `${name.toLowerCase().replace(' ', '')}@myb-roster.local`, claims = (/** @type {string} */ name) => ({ name, member: name });
        /** @type {Record<string, any>} */ const users = {
            'A. None': null,
            'B. Off': { disabled: true, customClaims: claims('B. Off') },
            'C. Ready': { customClaims: claims('C. Ready') },
            'D. Outside': {},
            'E. Theirs': { customClaims: claims('F. Another') },
            'G. Tier': { customClaims: { ...claims('G. Tier'), admin: true } },
            'H. Stopped': { customClaims: claims('H. Stopped') },
        };
        const names = Object.keys(users), list = names.filter(n => users[n]).map(n => ({ email: at(n), ...users[n] }));
        const { setUp } = summariseAccountGaps(list, { processMembers: names, adminSet: new Set(), managerSet: new Set() });
        const { document: page } = domFrom('<div id="list"></div>');
        content = byId.resetRequestsContent = page.getElementById('list');
        requestsNext = names.map(memberName => ({ memberName, codeStopped: memberName === 'H. Stopped' }));
        const queue = make(), said = () => Object.fromEntries([...content.querySelectorAll('.rr-row')].map((/** @type {any} */ r) => [r.dataset.row, r.querySelector('.rr-remedy').textContent]));
        await queue.load();
        assert.deepEqual([...new Set(Object.values(said()))], ['Check the account below', 'Their code was stopped after five wrong tries. Ask if that was them, then give another below in Account status'], 'not answered yet');
        queue.accountsAre(setUp);
        assert.deepEqual(said(), {
            'A. None': 'No account yet — run Set up accounts', 'B. Off': 'Account disabled — run Set up accounts', 'C. Ready': 'Give a code below in Account status',
            'D. Outside': 'Their login wasn’t set up by the app — run Set up accounts', 'E. Theirs': 'Their login belongs to somebody else — see Staff Login Accounts',
            'G. Tier': 'Give a code below in Account status', 'H. Stopped': 'Their code was stopped after five wrong tries. Ask if that was them, then give another below in Account status' });
        for (const n of names) assert.equal(/give a(nother)? ?(code)?/i.test(said()[n]), accountState(users[n] && { email: at(n), ...users[n] }) === 'usable', `${n}: a code is given only to a usable login`);
        queue.accountsAre([]);   // Set up accounts has been run, and the check has answered again
        assert.equal(said()['A. None'], 'Give a code below in Account status');
        queue.accountsAre(null);
        assert.equal(said()['A. None'], 'Check the account below', 'the next check could not answer');
        assert.deepEqual(reported, [['resets', names.length]]);
        assert.equal(chip.textContent, String(names.length));
        assert.deepEqual(opened, [true], 'something to action opens the card');
    });

    // A return to the tab REFRESHES the card and never re-opens one the admin closed (operations-app.js's
    // visibilitychange asks with autoOpen: false). Nothing failed if it did (an audit, 18 Dec 2026).
    test('a refresh that finds a request leaves the card as the admin left it', async () => {
        requestsNext = [{ memberName: 'C. Ready' }];
        await make().load({ autoOpen: false });
        assert.deepEqual(reported, [['resets', 1]], 'premise: the request was found');
        assert.deepEqual(opened, [], 'a refresh re-opened a card the admin had closed');
    });

    test('a re-read keeps the keyboard in the row it was in', async () => {
        requestsNext = [{ memberName: 'C. Ready' }];
        const { load } = make();
        await load();
        _place.length = 0;
        await load({ autoOpen: false });
        assert.equal(_place.length, 1, 'a return to the tab took the keyboard off Clear');
        assert.match(content.innerHTML, /class="rr-row" data-row="C\. Ready"/, 'what the row is found again by');
    });

    // The list is read again over the network, and a Clear live meanwhile sends a second delete: of a request the
    // colleague has made since, or one that fails and calls a cleared request not cleared (review, 1 Jan 2027).
    test('a request cleared stays off until the list without it is drawn', async () => {
        const { document: page } = domFrom('<div id="list"></div>'), again = deferred();
        content = byId.resetRequestsContent = page.getElementById('list');
        requestsNext = [{ memberName: 'C. Ready' }];
        await make().load();
        requestsNext = () => again.promise;
        const clear = content.querySelector('.btn-rr-clear');
        clear.click(); await drain();
        assert.deepEqual([requestReads, clear.isConnected, clear.disabled], [2, true, true]);
        again.resolve([]); await drain();
        assert.equal(content.querySelector('.btn-rr-clear'), null);
    });

    test('a name is escaped, in the text and in the Clear it targets', async () => {
        requestsNext = [{ memberName: 'X" onclick="y' }];
        await make().load();
        assert.doesNotMatch(content.innerHTML, /data-member="X" onclick/);
        assert.match(content.innerHTML, /data-member="X&quot; onclick=&quot;y"/);
    });

    test('a reload asked for mid-load is queued, never raced, and keeps the strongest open it stood in for', async () => {
        const first = deferred(), second = deferred();
        const answers = [first.promise, second.promise];
        requestsNext = () => answers.shift();
        const { load } = make();
        const a = load({ autoOpen: false });
        await drain();
        load({ autoOpen: true });                        // a deep link while the first is out…
        load({ autoOpen: false });                       // …and a return to the tab
        await drain();
        assert.equal(requestReads, 1, 'a second read raced the first');
        first.resolve([]);                               // the first finds nothing…
        await a; await drain();
        assert.equal(requestReads, 2, 'the queued reload never ran');
        second.resolve([{ memberName: 'A. Late' }]);   // …the one queued behind it finds a request
        await drain();
        assert.deepEqual(reported, [['resets', 0], ['resets', 1]], 'the last word belongs to the load started last');
        assert.deepEqual(opened, [true], 'the deep link\'s open was dropped by the quieter ask after it');
    });

    test('a queue that could not be read says "couldn\'t check" to the strip, and drops a stale count', async () => {
        chip.textContent = '3';
        const fault = requestsNext = new Error('permission-denied');
        const said = [], error = console.error; console.error = (...a) => { said.push(a); };
        await make().load().finally(() => { console.error = error; });
        assert.equal(said[0]?.[1], fault, 'the fault itself is in the console, as the other card\'s is');
        assert.deepEqual(unchecked, ['resets']);
        assert.deepEqual(reported, [], 'a failed load is never a reassuring zero');
        assert.equal(chip.textContent, '');
        assert.match(content.textContent, /Couldn’t load the password reset requests/);
    });
});

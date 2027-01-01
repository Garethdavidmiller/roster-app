// @lane unit
/**
 * admin-saved-changes.test.mjs — THE CONTROLS MUST SURVIVE THEIR OWN SUCCESS, AND THE LIST MUST NOT SAY MORE THAN IT
 * KNOWS.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-saved-changes.test.mjs
 *
 * By what a wrong answer costs:
 *   1. A CONTROL STUCK AFTER SUCCESS, which nobody can report, as the first delete works. `Delete selected` lives outside
 *      the table body, so no redraw replaces it: it once worked exactly once a page load. (A row's ✕ is redrawn.)
 *   2. STUCK AFTER FAILURE, so the fix for the first cannot undo the second.
 *   3. A RESTORE THAT OVERREACHES: the label and `disabled` are the handler's; whether it SHOWS is the renderer's.
 *   4. SOMEBODY ELSE'S RECORD. "All staff" is for an admin or manager. Two layers hold it (the button hidden, and the
 *      handler refusing), so each has its own case: with the first intact the second never fires from a real tap.
 *   5. CLAIMING COMPLETENESS. `coversAllStaff()` is asked at RENDER time, because the toggle only STARTS a load: one that
 *      failed or is still running leaves a cache holding ONE member under a list that says everyone.
 *
 * `firebase-client.js` and `admin-override-store.js` are mocked; the handlers are reached by FIRING THE REAL LISTENERS
 * `initSavedChanges` attaches, because the bugs were in the wiring, not in a rule.
 */

import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';

// THE FAKE DOM
// Elements are created on demand so any id the module reaches for exists and is inspectable.
// `#overrideTableBody` additionally answers `querySelectorAll('.row-select:checked')` from a list
// the test controls — that selector is how the handler learns which rows to delete.

/** @type {Record<string, any>} */
let _els = {};
/** @type {any[]} */
let _checked = [];

/** A row's own control as a real element, so `closest` answers as a browser does. @param {'btn-delete'|'btn-edit'} cls @param {string} id @returns {any} */
const rowControl = (cls, id) => {
    const btn = domFrom(`<button type="button" class="${cls}">✕</button>`).document.querySelector('button');
    if (btn) btn.dataset.id = id;
    return btn;
};

function makeEl(/** @type {string} */ id) {
    /** @type {string[]} */ const classes = [];
    /** @type {any[]} */    let kids = [];
    let own = '', html = '';
    const node = {
        id,
        value: '',
        // A REBUILT LIST HAS NO TICKED BOXES, as in a browser: replacing the body's markup destroys the old
        // checkboxes. The renderer now carries ticks across a rebuild by id (slow-save audit, 14 Dec 2026), and asks
        // the body afterwards — a fake still answering with the old ticks would report a selection nothing holds.
        get innerHTML() { return html; },
        set innerHTML(v) { html = String(v ?? ''); if (id === 'overrideTableBody') { _checked = []; kids = []; } },   // …and its old cards
        disabled: false,
        hidden: false,
        dataset: /** @type {Record<string, string>} */ ({}),
        style: /** @type {Record<string, string>} */ ({}),
        // `textContent` COMPOSES over appended children, as the real DOM does. That is not padding:
        // `setStatus` builds an `aria-hidden` span plus a text node, and its whole design rests on
        // `textContent` reading back the original string afterwards. A fake that stored a flat
        // string would make every assertion below pass against a `setStatus` that appended nothing.
        get textContent() { return own + kids.map(k => k.textContent).join(''); },
        set textContent(v) { own = String(v ?? ''); kids = []; },
        /** What was appended, in order — the rendered cards, so a test can read the list's ORDER. */
        get _kids() { return kids; },
        classList: {
            add: (/** @type {string} */ c) => { if (!classes.includes(c)) classes.push(c); },
            remove: (/** @type {string} */ c) => { const i = classes.indexOf(c); if (i >= 0) classes.splice(i, 1); },
            contains: (/** @type {string} */ c) => classes.includes(c),
        },
        // ATTRIBUTES, because the two-tap confirm now renames the control while armed (v23.16) and
        // a fake with no `getAttribute` would throw inside the handler — aborting the bulk delete
        // this whole suite exists to exercise, in exactly the way the fake DOM's missing `toggle`
        // did to the renderer at v23.12. Kept as a plain map so a test can seed and read one.
        /** @type {Record<string, string>} */ _attrs: {},
        getAttribute(/** @type {string} */ k) { return k in this._attrs ? this._attrs[k] : null; },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this._attrs[k] = String(v); },
        /** @type {Record<string, Function[]>} */ _on: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (this._on[t] ??= []).push(fn); },
        appendChild(/** @type {any} */ child) { if (child) kids.push(child); return child; },
        querySelectorAll(/** @type {string} */ sel) {
            if (id === 'overrideTableBody') {
                if (sel === '.row-select:checked') return _checked;
                // Any other selector is answered by a REAL DOM drawn from the rebuilt cards' markup (test/fake-dom.mjs),
                // so it finds what a browser would. Ticking a box found there ticks it in the list (block 18).
                const { document: cards } = domFrom(kids.map(k => String(k.innerHTML ?? '')).join(''));
                return [...cards.querySelectorAll(sel)].map(real => {
                    const box = { dataset: { ...real.dataset }, _on: false,
                        get checked() { return box._on; }, set checked(v) { box._on = !!v; if (v && !_checked.includes(box)) _checked.push(box); } };
                    return box;
                });
            }
            return [];
        },
        /** Select all sits in its label, which goes when nothing is listed. */
        _label: { hidden: false },
        closest() { return this._label; },   // asked for its label alone
        /** setStatus reaches for this to build its nodes. */
        ownerDocument: null,
        /** Where focus goes after a delete is part of what a control does (block 17's "Save anyway" moves it). */
        focus() { /** @type {any} */ (fakeDocument).activeElement = node; },
    };
    node.ownerDocument = /** @type {any} */ (fakeDocument);
    return node;
}
function el(/** @type {string} */ id) { return (_els[id] ??= makeEl(id)); }

/** Fire a listener the module attached. The bulk handler is only reachable this way. */
async function fire(/** @type {string} */ id, /** @type {string} */ type) {
    for (const fn of _els[id]?._on?.[type] ?? []) await fn({ target: { closest: () => null } });
}

/** A ticked row, as `querySelectorAll('.row-select:checked')` returns it. */
const row = (/** @type {string} */ id) => ({ dataset: { id } });

/** A detached node, enough for `setStatus`'s span and for the month-filter's `<option>`s. */
const detached = (/** @type {string} */ text = '') => ({
    value: '', textContent: text, selected: false, setAttribute() {}, addEventListener() {}, dataset: {},   // as every element has: a saved-change card carries its kind
});
const fakeDocument = {
    getElementById: (/** @type {string} */ id) => _els[id] ?? null,
    createElement:  () => detached(),
    createTextNode: (/** @type {string} */ t) => detached(t),
};
global.document = /** @type {any} */ (fakeDocument);

// THE MOCKS
// `writeWithClaimRetry` runs the thunk it is given, so the production retry shape is preserved and
// a test can still make the commit fail.

/** @type {() => Promise<void>} */
let _commit = async () => {};
/** Document ids every committed delete removed, in order. @type {string[]} */
let _deleted = [];
/** The size of every delete — one transaction each, v25.89 — that reached its commit, in order. @type {number[]} */
let _batchSizes = [];
/** What each delete was handed: the rows AS SHOWN, which the store compares with the server. @type {any[][]} */
let _handed = [];
/** The verdict of a long bulk delete's whole-list pre-check (`staleDeleteVerdict`). @type {string|null} */
let _staleVerdict = null;
/** Refuse only the Nth delete call (a colleague racing a later chunk), or every one when 0. */
let _refuseOnCall = 0;
/** The next write runs again if it fails, as a stale claim's does (claim-retry.js). */
let _retryOnce = false;
/** What a colleague had deleted before this page's delete reached the server. @type {Set<string>} */
let _goneFirst = new Set();
/** The ids each landed delete took out of the cache (`landWrite`). @type {string[][]} */
let _removed = [];

/** v24.38: the delete paths refuse up front when nobody is signed in. */
const _mockAuth = { currentUser: /** @type {any} */ ({ uid: 'admin' }) };

mock.module('../firebase-client.js', {
    namedExports: {
        db: {},
        auth: _mockAuth,
        writeWithClaimRetry: async (/** @type {Function} */ fn) => { const again = _retryOnce; _retryOnce = false; return again ? fn().catch(() => fn()) : fn(); },
        COLLECTIONS: { overrides: 'overrides' },
        // Only so the REAL store below can load for its failure wording; nothing here reads Firestore.
        ...Object.fromEntries(['collection', 'query', 'where', 'orderBy', 'limit', 'getDocs', 'getDoc', 'doc',
            'runTransaction', 'writeBatch', 'whenOwnWritesSentFor'].map(n => [n, () => { throw new Error(`${n} is not used here`); }])),
    },
});
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve() } });
/** A FAILED DELETE'S WORDS ARE THE STORE'S REAL ONES (`deleteFailureLine`, 25 Nov 2026), loaded under their
 *  own query string beside the mocked store below, so the wording these tests read is what ships. So are the
 *  RULES a delete is sized by: which older copies of a day go with a deleted row (`withManualDuplicates`, v24.53)
 *  and how the rows are cut into chunks that never split a day (`deleteChunks`, v25.89). The real instance's cache
 *  is given the mocked rows before each is asked (`real`, below), so no copy of either rule lives here to drift. */
const realStore = await import('../admin-override-store.js?real');
const { deleteFailureLine } = realStore;
/** Ask the REAL store, over the rows this test set. @template T @param {() => T} ask @returns {T} */
const real = (ask) => { realStore.setAllOverrides(_rows); return ask(); };
/** A record's `createdAt` as Firestore hands it over (`tsToMillis`, override-utils.js): a bare number reads as 0. @param {number} ms */
const at = (ms) => ({ toMillis: () => ms });
/** Rows the store will hand back, and whether it claims to hold EVERY member. Both are `let`s
 *  because the render's two disclosure questions — whose rows are these, and do we know about
 *  everyone — are answered from them, and a fixed mock can only ever exercise one answer. */
/** @type {any[]} */ let _rows = [];
/** @type {string|null} */ let _refuseDelete = null;
let _coversAll = true;
/** Every `loadOverrides` call, so a test can tell "it fetched first" from "it rendered anyway". */
/** @type {any[]} */ let _loads = [];
/** Whether the selected member's records have been READ, and whether their last read failed — the
 *  two answers that tell an unread member from one with nothing recorded (block 9). */
let _authority = true;
let _loadFailed = false;
/** Whether the last ALL-STAFF read hit the collection cap (`isTruncated`) — store state a member read never resets (block 9). */
let _truncated = false;

mock.module('../admin-override-store.js', {
    namedExports: {
        // Default: empty AFTER the delete is the worst presentation and the simplest to set up —
        // `renderTable` returns from its `!rows.length` branch before the line that would have
        // hidden the button.
        getAllOverrides: () => _rows,
        // v25.89: a delete is ONE transaction in the store — compared with what the page showed and
        // deleted together (admin-override-store.test.mjs, block 6, drives the real one). Here it stands
        // for that: `_refuseDelete`, when set, is the line it refuses with before deleting anything, on
        // every call or only the `_refuseOnCall`-th; `_commit` stands for its commit.
        deleteIfUnchanged: async (/** @type {any[]} */ items) => {
            _handed.push(items);
            if (_refuseDelete && (!_refuseOnCall || _handed.length === _refuseOnCall)) {
                throw Object.assign(new Error(_refuseDelete), { code: 'overrides/delete-refused', line: _refuseDelete });
            }
            const ids = items.map(x => (typeof x === 'string' ? x : x.id));
            _batchSizes.push(ids.length); await _commit(); _deleted.push(...ids);
            return new Set(ids.filter(id => _goneFirst.has(id)));
        },
        asShown: (/** @type {string[]} */ ids) => ids.map(id => _rows.find(o => o.id === id) ?? id),
        staleDeleteVerdict: async () => _staleVerdict,
        DELETE_REFUSED: 'overrides/delete-refused',
        deleteFailureLine,
        // The real one is admin-override-store.test.mjs block 2a: drawn at once.
        landWrite: (/** @type {any[]} */ _w, /** @type {string[]} */ ids, /** @type {() => void} */ draw) => { _removed.push([...ids]); draw(); },
        isTruncated: () => _truncated,
        coversAllStaff: () => _coversAll,
        // Asked about SOMEBODY: a list that asked about no name at all passed every case while the name was ignored.
        hasOverrideAuthorityFor: (/** @type {string} */ name) => _authority && !!name,
        loadFailedFor: (/** @type {string} */ name) => (_loadFailed && name === el('fieldMember').value ? 'error' : undefined),
        OVERRIDES_QUERY_CAP: 400,
        // What the page knows of the clerks' allowances (block 17): a delete's question is asked on them.
        allowanceFiguresState: () => _figures.state,
        allowanceFiguresHeld: () => _figures.held,
        loadOverrides: async (/** @type {any} */ opts) => { _loads.push(opts); },
        // The real rules, over this test's rows (`real`, above).
        withManualDuplicates: (/** @type {string[]} */ ids) => real(() => realStore.withManualDuplicates(ids)),
        deleteChunks: (/** @type {string[]} */ picked, /** @type {number} */ size) => real(() => realStore.deleteChunks(picked, size)),
    },
});

/** What the over-allowance planner answers a delete, and every question it was asked (block 17). The
 *  RULE is the week grid's own (`planAlDelete`, admin-al-week-save.test.mjs drives it with invented
 *  members); what only this file can see is that both controls ASK it, and what they do with the answer. */
/** @type {any} */ let _overage = null;
/** @type {any[]} */ let _planned = [];
/** The clerks' allowance figures as the store reports them (block 17). */
const _figures = { state: 'loaded', held: true };
mock.module('../admin-al-week-save.js', {
    namedExports: { planAlDelete: (/** @type {any} */ args) => { _planned.push(args); return _overage; } },
});
/** Every over-allowance bar raised, RECORDED: its words and what "Save anyway" runs. @type {any[]} */
let _bars = [];

const { initSavedChanges, renderTable, resetTableMemberFilter } = await import('../admin-saved-changes.js');
const { unreadListHtml } = await import('../admin-saved-changes-render.js');
const { TWO_TAP_MIN_MS } = await import('../two-tap.js');

const PAGE_IDS = ['overrideTableBody', 'bulkDeleteBtn', 'listFeedback', 'selectAllOverrides',
                 'overridesMonthFilter', 'fieldMember', 'fieldDate', 'listCount',
                 'showAllOverridesBtn', 'overridesCountChip'];

/**
 * Reset the page between tests IN PLACE, and wire the module exactly once.
 *
 * `initSavedChanges` guards its wiring to once per page life — which is the fix this suite also
 * covers (v21.94) — so the listeners belong to the element OBJECTS that existed at the first call.
 * Rebuilding `_els` would leave every handler mutating detached nodes while the assertions read
 * fresh ones, and each test after the first would pass or fail for the wrong reason. So the
 * properties are cleared rather than the objects replaced.
 */
/** What each delete handed the week grid (`onOwnWrite`, admin-own-write.js), in order. @type {any[][]} */
/** What each delete handed to Undo. @type {any[]} */ let _undos = [];
let _ownWrites = [];
/** The order the week grid and `onAfterSave` heard about a delete. @type {string[]} */
let _order = [];
/** Every press of a row's ✎, as the page was handed it. @type {any[]} */
let _edits = [];
/** The days the week grid answers it cleared, given what it was handed. @type {(rows: any[]) => string[]} */
let _clears = () => [];
/**
 * @param {{ isAdmin?: boolean, isManager?: boolean, formatDate?: (iso: string) => string, sendAlone?: any }} [roles]
 */
function setup(roles = {}) {
    _checked = [];
    _rows = [];
    _coversAll = true;
    _authority = true;
    _loadFailed = false;
    _truncated = false;
    _loads = [];
    for (const id of PAGE_IDS) {
        const e = el(id);
        e.textContent = '';
        e.innerHTML = '';
        e.value = '';
        e.disabled = false;
        e.className = '';
        e.style = {};
        for (const k of Object.keys(e.dataset)) delete e.dataset[k];
        for (const k of Object.keys(e._attrs)) delete e._attrs[k];
        e.classList.remove('confirming');
    }
    // The bulk button's idle accessible name, as admin.html gives it.
    el('bulkDeleteBtn').setAttribute('aria-label', 'Delete selected changes');
    // Called EVERY time, not only the first. The module applies its deps on every call and guards
    // only the WIRING (`_wired`), which is what lets a test run the same listeners under a
    // different identity — and the identity is the subject of block 4.
    _ownWrites = []; _order = []; _clears = () => []; _edits = []; _undos = [];
    _overage = null; _planned = []; _bars = []; _figures.state = 'loaded'; _figures.held = true; /** @type {any} */ (fakeDocument).activeElement = null;
    initSavedChanges({
        currentIsAdmin: roles.isAdmin ?? true, currentIsManager: roles.isManager ?? false,
        onEditRow: (/** @type {any} */ e) => { _edits.push(e); }, onAfterSave: () => { _order.push('afterSave'); },
        // RECORDED, not discarded: what a delete hands the week grid is the claim block 16 checks.
        onOwnWrite: (/** @type {any[]} */ rows) => { _ownWrites.push(rows); _order.push('week'); return _clears(rows); },
        offerUndo: (/** @type {any} */ landed) => { _undos.push(landed); },
        formatDate: roles.formatDate ?? ((/** @type {string} */ s) => s),
        showALConfirm: (/** @type {any} */ q) => { _bars.push(q); },
        sendAlone: roles.sendAlone ?? ((/** @type {() => Promise<any>} */ write) => write()),
    });
    // `_tableShowAllOverrides` is module state and survives a test. Put it back through the
    // module's own reset, or one test's toggle decides the next test's answer.
    resetTableMemberFilter();
}

/** Arm the two-tap confirm, then commit. The first press only arms; the second is the delete. */
async function bulkDelete(/** @type {string[]} */ ids) {
    _checked = ids.map(row);
    await fire('bulkDeleteBtn', 'click');   // arms: sets .confirming
    await fire('bulkDeleteBtn', 'click');   // deletes
}

beforeEach(() => { _commit = async () => {}; _deleted = []; _batchSizes = []; _handed = []; _staleVerdict = null; _refuseOnCall = 0; _removed = []; _mockAuth.currentUser = { uid: 'admin' }; setup(); });

// The two-tap confirm disarms after 5 s and the list feedback fades after 6 s, both on REAL timers
// nothing here waits for — so they held the process open after the last test, 6.3 s of wall for
// ~200 ms of tests (test audit, 7 Nov 2026). Mocked file-wide, they are fake timers the reset
// throws away; the one test that steps through the five seconds still mocks its own (`t.mock`).
// Not `--test-force-exit`, which has silently dropped tests in this repo.
//
// THE TWO TAPS ARE TWO (confirm review, Nov 2026): a tap sooner than `TWO_TAP_MIN_MS` after arming is
// the same gesture and confirms nothing (two-tap.js). That minimum is read on
// `performance.now()`, which here moves on by the minimum at every read, so each tap in these cases
// lands as a separate, considered one; the case that taps twice AT ONCE pins its own clock (section 1d).
let _clock = 0;
beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); mock.method(performance, 'now', () => (_clock += TWO_TAP_MIN_MS)); });
afterEach(() => { mock.timers.reset(); mock.restoreAll(); });


describe('0. signed out (v24.38)', () => {
    test('a bulk delete with nobody signed in says so, sends nothing, and leaves the button usable', async () => {
        let commits = 0;
        _commit = async () => { commits++; };
        _mockAuth.currentUser = null;
        await bulkDelete(['a', 'b']);
        assert.equal(commits, 0, 'nothing reaches Firestore');
        assert.match(el('listFeedback').textContent, /signed out/, 'not "check your connection"');
        assert.equal(el('bulkDeleteBtn').disabled, false);
    });
});

describe('1. stuck after SUCCESS — the shipped defect', () => {
    test('the button is usable again after a delete that worked', async () => {
        await bulkDelete(['a', 'b', 'c']);
        assert.deepEqual(_undos, [{ removed: _ownWrites.at(-1) }], 'Undo is handed every row that went, or it would put back only some');
        assert.equal(_undos[0].removed.length, 3);
        const btn = el('bulkDeleteBtn');
        assert.equal(btn.disabled, false,
            'one successful bulk delete left the button disabled for the rest of the page life');
        assert.equal(btn.textContent, 'Delete selected',
            'the button kept its in-flight label — a manager reads "Deleting 3…" on a control that is doing nothing');
    });

    test('a SECOND bulk delete still reaches Firestore', async () => {
        // The cost of the defect, stated as behaviour rather than as button state: the handler
        // returns early on `!checkedRows.length`, but a dead button never fires at all, so the
        // second delete simply never happened. Counting commits is what shows that.
        let commits = 0;
        _commit = async () => { commits += 1; };
        await bulkDelete(['a']);
        await bulkDelete(['b']);
        assert.equal(commits, 2, 'the second bulk delete never committed');
    });

    test('and it is left usable even when the delete emptied the list', async () => {
        // The worst presentation: `renderTable()` takes its `!rows.length` early return BEFORE the
        // line that hides the button, so a dead "Deleting 1…" sits above "No recorded changes yet".
        selectMember('G. Miller');
        await bulkDelete(['only-row']);
        assert.match(el('overrideTableBody').innerHTML, /No recorded changes yet/,
            'this test is not exercising the empty-list branch it was written for');
        assert.equal(el('bulkDeleteBtn').disabled, false);
        assert.equal(el('bulkDeleteBtn').textContent, 'Delete selected');
    });
});

describe('1c. the confirm is armed for ONE selection (v25.06, whole-app review)', () => {
    // "⚠ Delete 1?" deleted whatever was ticked by the second tap: arm with one row, press Select
    // all (or tick two more) inside the five seconds, and all three went, under a label naming one.
    test('changing the selection disarms, and the next tap re-arms for the new count', async () => {
        _checked = ['a'].map(row);
        await fire('bulkDeleteBtn', 'click');
        assert.equal(el('bulkDeleteBtn').textContent, 'Delete 1?');
        _checked = ['a', 'b', 'c'].map(row);
        await fire('selectAllOverrides', 'change');
        assert.equal(el('bulkDeleteBtn').textContent, 'Delete selected', 'the armed label must not survive a new selection');
        await fire('bulkDeleteBtn', 'click');
        assert.deepEqual(_deleted, [], 'the tap after a selection change arms — it never deletes');
        assert.equal(el('bulkDeleteBtn').textContent, 'Delete 3?');
        await fire('bulkDeleteBtn', 'click');
        assert.deepEqual([..._deleted].sort(), ['a', 'b', 'c']);
    });
    test('a selection that changed with no change event still needs its own confirm', async () => {
        _checked = ['a'].map(row);
        await fire('bulkDeleteBtn', 'click');            // armed for ['a']
        _checked = ['a', 'b'].map(row);                  // a redraw, say — nothing announced it
        await fire('bulkDeleteBtn', 'click');
        assert.deepEqual(_deleted, [], 'armed for one row, it must not delete two');
        assert.equal(el('bulkDeleteBtn').textContent, 'Delete 2?');
    });
});

describe('1d. a double tap is one gesture — its second tap deletes nothing (confirm review, Nov 2026)', () => {
    // Both Saved Changes deletes armed and then deleted on the second tap of a double tap, which the Pay
    // Calculator's Clear already refused. The clock is held still here, so the two taps are at once.
    test('the row ✕ and Delete selected each stay armed through it, and a later tap deletes', async () => {
        mock.method(performance, 'now', () => _clock);
        _rows = [{ id: 'a', memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL', source: 'manual' }];
        const target = rowControl('btn-delete', 'a');
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // arms
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // the same gesture
        assert.deepEqual(_deleted, [], 'the row ✕ deleted on the second tap of a double tap');
        assert.equal(target.textContent, 'Delete?', 'still asking');

        _checked = ['a'].map(row);
        await fire('bulkDeleteBtn', 'click');
        await fire('bulkDeleteBtn', 'click');
        assert.deepEqual(_deleted, [], 'Delete selected deleted on the second tap of a double tap');
        assert.equal(el('bulkDeleteBtn').textContent, 'Delete 1?');
        _clock += TWO_TAP_MIN_MS;
        await fire('bulkDeleteBtn', 'click');
        assert.deepEqual(_deleted, ['a'], 'a tap once the minimum has passed is the confirmation');
    });
});

describe('1b. the accessible NAME travels with the label (v23.16, external review)', () => {
    test('while armed it says so, and after the delete it says what it said before', async () => {
        _checked = ['a'].map(row);
        await fire('bulkDeleteBtn', 'click');   // arms
        assert.equal(el('bulkDeleteBtn').getAttribute('aria-label'), 'Confirm delete 1 selected change',
            'a destructive two-step control has to announce that its meaning changed');
        await fire('bulkDeleteBtn', 'click');   // deletes
        assert.equal(el('bulkDeleteBtn').getAttribute('aria-label'), 'Delete selected changes',
            'and change back — the glyph returning with the name still saying Confirm is the shipped shape');
    });

    // WCAG 2.5.3 Label in Name, the rule axe 4.14 runs (72-hour review, 6 Nov 2026): the armed button
    // SHOWS a count, so its name must carry "delete N" as the same words in the same order — it said
    // "Confirm delete selected changes" under "⚠ Delete 3?". axe's word rule restated small:
    // case-folded, a bracketed aside dropped, anything not a letter or a digit a gap (the ⚠ included).
    test('the armed name contains what the armed button shows, for one and for many', async () => {
        const words = (/** @type {string} */ t) => t.normalize('NFKD').toLowerCase().replace(/\([^()]*\)/g, ' ')
            .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
        const contains = (/** @type {string} */ name, /** @type {string} */ shown) => {
            const n = words(name), v = words(shown);
            return n.some((_, i) => v.every((w, j) => n[i + j] === w));
        };
        for (const ids of [['a'], ['a', 'b', 'c']]) {
            _checked = ids.map(row);
            await fire('selectAllOverrides', 'change');   // a fresh selection starts disarmed
            await fire('bulkDeleteBtn', 'click');         // arms
            const shown = el('bulkDeleteBtn').textContent, name = el('bulkDeleteBtn').getAttribute('aria-label');
            assert.equal(shown, `Delete ${ids.length}?`);
            assert.ok(contains(name, shown), `the button shows "${shown}" but is named "${name}"`);
            assert.match(name, /^Confirm delete/, 'and the name still says its meaning changed');
        }
    });

    test('re-armed for a new selection while armed, the name follows the new count — it once read "Confirm confirm …"', async () => {
        _checked = ['a'].map(row);
        await fire('bulkDeleteBtn', 'click');             // armed for one
        _checked = ['a', 'b'].map(row);                   // a redraw — nothing announced it
        await fire('bulkDeleteBtn', 'click');             // re-armed for two, while still armed
        assert.equal(el('bulkDeleteBtn').getAttribute('aria-label'), 'Confirm delete 2 selected changes');
        await fire('bulkDeleteBtn', 'click');             // deletes
        assert.equal(el('bulkDeleteBtn').getAttribute('aria-label'), 'Delete selected changes');
    });

    test('a FAILED delete puts the name back too', async () => {
        _commit = async () => { throw Object.assign(new Error('nope'), { code: 'unavailable' }); };
        await bulkDelete(['a']);
        assert.equal(el('bulkDeleteBtn').getAttribute('aria-label'), 'Delete selected changes');
    });
});

describe('2. stuck after FAILURE — what the original catch was for', () => {
    test('a failed delete leaves the button pressable, so the admin can retry', async () => {
        _commit = async () => { throw Object.assign(new Error('nope'), { code: 'unavailable' }); };
        await bulkDelete(['a', 'b']);
        assert.equal(el('bulkDeleteBtn').disabled, false);
        assert.equal(el('bulkDeleteBtn').textContent, 'Delete selected');
    });

    test('and it says what went wrong, without the glyph being announced', async () => {
        _commit = async () => { throw Object.assign(new Error('nope'), { code: 'unavailable' }); };
        await bulkDelete(['a']);
        // `setStatus` puts the ⚠ in an `aria-hidden` span; `textContent` still reads back the whole
        // string, which is the property that let the migration happen without touching assertions.
        assert.match(el('listFeedback').textContent, /You appear to be offline/);
        assert.equal(el('listFeedback').className, 'list-feedback error');
        assert.equal(el('listFeedback').getAttribute('aria-live'), 'polite', 'a refusal is said here alone');
    });
});

describe('3. the restore must not overreach', () => {
    test('it puts back the LABEL and leaves VISIBILITY to the renderer', async () => {
        // Forcing `display` here would leave a live primary action above a list with nothing
        // ticked — the same defect the v16.19 paycalc fix removed, arriving from the other side.
        // With the list now empty, nothing is ticked, so the button must not have been re-shown.
        el('bulkDeleteBtn').style.display = 'none';
        await bulkDelete(['a']);
        assert.equal(el('bulkDeleteBtn').style.display, 'none',
            'the handler re-showed the button; `_updateBulkDeleteVisibility` owns that decision');
    });

    test('an empty selection does nothing at all — no arm, no commit', async () => {
        let commits = 0;
        _commit = async () => { commits += 1; };
        _checked = [];
        await fire('bulkDeleteBtn', 'click');
        await fire('bulkDeleteBtn', 'click');
        assert.equal(commits, 0);
        assert.equal(el('bulkDeleteBtn').classList.contains('confirming'), false,
            'a press with nothing ticked armed the confirm, so the NEXT press would delete blind');
    });
});

// WHO MAY SEE WHOSE RECORD, AND WHAT THE LIST IS ENTITLED TO CLAIM.
//
// Both blocks below drive the REAL listeners and the REAL render, because both defects are wiring:
// the rules they lean on (who is admin, does the cache cover everyone) are trivially right in
// isolation, and what shipped wrong was which of them the render asked.
//
// The observable is `#listCount`. It is not a proxy chosen for convenience — it is the sentence the
// card puts on screen, it names the population ("(all staff)"), and it is computed from the same
// `memberFilter` that decides which rows get built. A list that counts five has five on it.

/** A saved change, as `getAllOverrides()` hands them over. */
const change = (/** @type {string} */ who, /** @type {string} */ date) =>
    ({ id: `${who}-${date}`, memberName: who, date, type: 'annual_leave', value: 'AL', source: 'manual' });

const MINE   = [change('G. Miller', '2026-09-01'), change('G. Miller', '2026-09-02')];
const THEIRS = [change('S. Siexample', '2026-09-03'), change('S. Siexample', '2026-09-04'), change('S. Siexample', '2026-09-05')];

/** Put a member in the page's member field, the way the Admin page always has one selected. */
function selectMember(/** @type {string} */ name) { el('fieldMember').value = name; }

describe('4. showing a colleague’s record to somebody who may not see it', () => {
    test('LAYER 1 — a self-service member is never offered the "All staff" toggle', () => {
        // Their own name is always selected, so `!selectedMember` is false for exactly the person
        // the gate exists for. Gating on it alone is what shipped, under a card whose tip says
        // "your own changes only" a few lines further down the page.
        setup({ isAdmin: false, isManager: false });
        selectMember('G. Miller');
        _rows = [...MINE, ...THEIRS];
        renderTable();
        assert.equal(el('showAllOverridesBtn').hidden, true,
            'a self-service member was offered the All-staff toggle');
    });

    test('...and a manager still is — this is a gate, not a removal', () => {
        setup({ isAdmin: false, isManager: true });
        selectMember('G. Miller');
        _rows = [...MINE, ...THEIRS];
        renderTable();
        assert.equal(el('showAllOverridesBtn').hidden, false,
            'the toggle managers use daily was hidden from them');
    });

    test('LAYER 2 — and if the control is reached anyway, the handler refuses', async () => {
        // Defence in depth, and the only way to exercise it is to fire the listener directly: with
        // layer 1 intact the button is hidden, so no tap can get here. That is precisely why it
        // needs its own case — a hidden button is still a live listener on a real page.
        setup({ isAdmin: false, isManager: false });
        selectMember('G. Miller');
        _rows = [...MINE, ...THEIRS];
        renderTable();
        assert.equal(el('listCount').textContent, '2 saved changes',
            'the member-only list is not what this case started from');

        await fire('showAllOverridesBtn', 'click');

        assert.equal(el('listCount').textContent, '2 saved changes',
            'a self-service member was shown every colleague’s recorded leave and absence');
        assert.equal(el('overridesCountChip').textContent, '2');
        assert.deepEqual(_loads, [], 'and it must not even go and FETCH everybody');
    });

    test('the same tap DOES work for a manager, so the refusal is about the role', async () => {
        setup({ isAdmin: false, isManager: true });
        selectMember('G. Miller');
        _rows = [...MINE, ...THEIRS];
        renderTable();
        await fire('showAllOverridesBtn', 'click');
        assert.equal(el('listCount').textContent, '5 saved changes (all staff)');
    });
});

describe('5. claiming a completeness the cache does not have', () => {
    test('until the all-staff load lands the list is one member\'s and says so; once it HAS, the same flag renders every member', async () => {
        setup({ isAdmin: true });
        selectMember('G. Miller');
        _rows = [...MINE];
        _coversAll = false;
        renderTable();
        await fire('showAllOverridesBtn', 'click');
        renderTable();   // a save or another member's read redraws while it is still out
        assert.equal(el('listCount').textContent, '2 saved changes', 'one member\'s rows were called "all staff"');

        _rows = [...MINE, ...THEIRS];   // the load returned
        _coversAll = true;
        await fire('overridesMonthFilter', 'change');

        assert.equal(el('listCount').textContent, '5 saved changes (all staff)');
        assert.equal(el('showAllOverridesBtn').textContent, 'This person only');
    });

    test('after the all-staff read failed, ONE tap on "All staff" asks again — never a dead first tap (4 Dec 2026)', async () => {
        // The toggle flipped the FLAG, which the failed read left on under an "All staff" label: the first
        // tap turned it off and redrew the same one-member list, so nothing visible happened until a second.
        setup({ isAdmin: true });
        selectMember('G. Miller');
        _rows = [...MINE];
        _coversAll = false;
        renderTable();
        await fire('showAllOverridesBtn', 'click');      // on: the read starts...
        renderTable();                                   // ...fails, and the store redraws the member's list
        assert.equal(el('showAllOverridesBtn').textContent, 'All staff', 'the label still offers all staff');

        await fire('showAllOverridesBtn', 'click');      // ONE tap, as the label invites
        assert.deepEqual(_loads, [{ everyone: true }, { everyone: true }],
            'the tap the label invited did nothing: it switched off a list that was never shown');

        _rows = [...MINE, ...THEIRS]; _coversAll = true; // this time the read lands
        renderTable();
        assert.equal(el('listCount').textContent, '5 saved changes (all staff)');
        await fire('showAllOverridesBtn', 'click');      // and ONE tap on "This person only" goes back
        assert.equal(el('listCount').textContent, '2 saved changes');
        assert.equal(el('showAllOverridesBtn').textContent, 'All staff');
    });
});


// 6. A pre-v24.48 DUPLICATE goes with the row that was deleted (external review, Oct 2026)
// Two manual records for one member and date — left by two editors saving at once before fixed ids.
// Deleting only the newer from Saved Changes let the older resurface as the day's value (here, annual
// leave reappearing under a rest-day correction somebody had just removed). The week editor's delete
// already took both; these two controls did not.
describe('6. deleting a day takes its older duplicate with it, from both Saved Changes controls', () => {
    const DUPES = () => [
        { id: 'old-al', memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL', source: 'manual', createdAt: at(1000) },
        { id: 'new-rd', memberName: 'G. Miller', date: '2026-06-16', type: 'correction', value: 'RD', source: 'manual', createdAt: at(2000) },
        { id: 'import', memberName: 'G. Miller', date: '2026-06-16', type: 'shift', value: '06:20-14:20', source: 'roster_import' },
    ];

    test('the row ✕ deletes the older copy too, keeps the import, and says so', async () => {
        _rows = DUPES();
        const target = rowControl('btn-delete', 'new-rd');
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // arms
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // deletes
        assert.deepEqual([..._deleted].sort(), ['new-rd', 'old-al']);
        assert.match(el('listFeedback').textContent, /1 earlier entry for that day/);
    });

    test('the row ✕ on the STALE copy deletes only that copy, and claims no older one (v24.53)', async () => {
        _rows = DUPES();
        const target = rowControl('btn-delete', 'old-al');
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // arms
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // deletes
        assert.deepEqual([..._deleted], ['old-al'], 'the newer record is what the day shows — it stays');
        assert.doesNotMatch(el('listFeedback').textContent, /earlier entr/);
    });

    test('Delete selected does the same for every picked row', async () => {
        _rows = DUPES();
        await bulkDelete(['new-rd']);
        assert.deepEqual([..._deleted].sort(), ['new-rd', 'old-al'], 'the import is not a duplicate and stays');
        assert.match(el('listFeedback').textContent, /Deleted 1 saved change, and 1 earlier entry for that day/);
        assert.equal(el('listFeedback').getAttribute('aria-live'), 'off', 'heard once, from the foot of the page, which has the Undo');
    });

    // Over several days, "for that day" named none of them (5 Dec 2026): the receipt says which.
    const TWO_DAYS = () => [
        ...DUPES(),
        { id: 'old-17', memberName: 'G. Miller', date: '2026-06-17', type: 'annual_leave', value: 'AL', source: 'manual', createdAt: at(1000) },
        { id: 'new-17', memberName: 'G. Miller', date: '2026-06-17', type: 'correction', value: 'RD', source: 'manual', createdAt: at(2000) },
        { id: 'plain-18', memberName: 'G. Miller', date: '2026-06-18', type: 'annual_leave', value: 'AL', source: 'manual', createdAt: at(2000) },
    ];

    test('Delete selected over several days says which of them the earlier entries were on', async () => {
        _rows = TWO_DAYS();
        await bulkDelete(['new-rd', 'new-17']);
        assert.deepEqual([..._deleted].sort(), ['new-17', 'new-rd', 'old-17', 'old-al']);
        assert.match(el('listFeedback').textContent, /Deleted 2 saved changes, and 2 earlier entries for those days/);
    });

    test('…and one of them, when only one day had an earlier entry', async () => {
        _rows = TWO_DAYS();
        await bulkDelete(['new-rd', 'plain-18']);
        assert.deepEqual([..._deleted].sort(), ['new-rd', 'old-al', 'plain-18']);
        assert.match(el('listFeedback').textContent, /Deleted 2 saved changes, and 1 earlier entry for one of those days/);
    });
});

// 7 · a stale delete is refused, from both controls (Oct 2026 production review)
// The store re-reads what a delete removes (admin-override-store.test.mjs, block 6). What only this
// file can show is that BOTH Saved Changes controls ask it, and that a refusal deletes nothing and
// says why rather than "check your connection".
describe('7. a delete over a colleague\'s newer edit is refused, and says so', () => {
    const ROW = () => [{ id: 'm_2026-06-16_G.%20Miller', memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL', source: 'manual' }];
    const LINE = 'Someone else has changed this since your list loaded, so nothing was deleted.';
    afterEach(() => { _refuseDelete = null; });

    test('the row ✕', async () => {
        _rows = ROW(); _refuseDelete = LINE;
        const target = rowControl('btn-delete', ROW()[0].id);
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // arms
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // tries
        assert.deepEqual(_deleted, [], 'a refused delete removed something');
        assert.match(el('listFeedback').textContent, /Someone else has changed this/);
    });

    test('Delete selected', async () => {
        _rows = ROW(); _refuseDelete = LINE;
        await bulkDelete([ROW()[0].id]);
        assert.deepEqual(_deleted, []);
        assert.match(el('listFeedback').textContent, /Someone else has changed this/);
    });
});


// A LONG BULK DELETE IS CHUNKED (Oct 2026 review)
// Firestore refuses a batch of more than 500 writes, so "select all" over a long list failed outright
// and read as a connection problem.
describe('8. a bulk delete larger than one batch', () => {
    const many = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => `r${i}`);

    test('commits in batches no larger than 200, and deletes every row', async () => {
        const ids = many(450);
        await bulkDelete(ids);
        assert.deepEqual(_batchSizes, [200, 200, 50]);
        assert.equal(_deleted.length, 450);
    });

    test('a later batch failing takes off the list only what WAS deleted', async () => {
        let n = 0;
        _commit = async () => { if (++n === 2) throw new Error('network'); };
        await bulkDelete(many(450));
        assert.deepEqual(_removed, [many(200)], 'the first batch is gone from the server, so from the list too');
        assert.match(el('listFeedback').textContent, /Deleted 200 of 450/, 'a part-way stop says how far it got');
        assert.deepEqual(_order, ['week', 'afterSave'], 'and what counts leave draws again, as after a whole delete');
    });

    test('a later batch refused for a stale claim goes again, and the batches already deleted do not', async () => {
        let n = 0;
        _commit = async () => { if (++n === 2) throw Object.assign(new Error('stale claim'), { code: 'permission-denied' }); };
        _retryOnce = true;
        await bulkDelete(many(450));
        assert.deepEqual(_handed.map(c => c.length), [200, 200, 200, 50]);
        assert.deepEqual(_deleted, many(450), 'each once');
    });

    // v25.89: each chunk is its own transaction, so a colleague's edit racing a LATER chunk refuses it
    // after an earlier one has landed. The refusal's own line says "nothing was deleted" — untrue here.
    test('a colleague\'s edit refusing a LATER chunk is reported as part done, never as "nothing was deleted"', async () => {
        _refuseDelete = 'Someone else has changed this since your list loaded, so nothing was deleted.'; _refuseOnCall = 2;
        try { await bulkDelete(many(450)); } finally { _refuseDelete = null; }
        const said = el('listFeedback').textContent;
        assert.deepEqual(_removed, [many(200)]);
        assert.match(said, /Deleted 200 of 450 before it stopped — the rest are still listed\. Someone else has changed one of them since your list loaded\. Reload the page to see the latest\.Reload the page$/,
            'the words, then the button that does it');
        assert.doesNotMatch(said, /nothing was deleted/, 'it claimed nothing was deleted after 200 were');
    });

    test('signed out while a LATER chunk was sending: the outcome is unknown, and it says so — never "the rest are still listed" (v25.89, review)', async () => {
        // A sign-out ends the WAIT, not the write (claim-retry.js): the chunk in flight can still land, so
        // the part-done count — and "the rest are still listed" — could be untrue the moment it was shown.
        let n = 0;
        _commit = async () => { if (++n === 2) throw Object.assign(new Error('signed out'), { code: 'auth/signed-out-during-request' }); };
        await bulkDelete(many(450));
        const said = el('listFeedback').textContent;
        assert.match(said, /You were signed out before this delete was confirmed\. Sign in again, then check Saved Changes\./);
        assert.doesNotMatch(said, /still listed/, 'it promised rows were still there while a chunk was still sending');
        assert.deepEqual(_removed, [many(200)], 'what did land still leaves the list');
    });

    test('a ticked day and the older copy it hides go in ONE chunk — a stop between chunks cannot split them (v25.89, review)', async () => {
        // The 200th ticked row has an older manual copy. The copies used to follow every ticked row, so the
        // row filled the first chunk and its copy fell into the second: refused there, the copy resurfaced as
        // the day's value under "Deleted 200 of 200".
        const ticked = many(200);
        _rows = [...ticked.map(id => ({ id, memberName: `M${id}`, date: '2026-06-16', type: 'shift', value: '07:00-15:00', source: 'manual', createdAt: at(2) })),
            { id: 'r199-old', memberName: 'Mr199', date: '2026-06-16', type: 'shift', value: '06:00-14:00', source: 'manual', createdAt: at(1) }];
        _refuseDelete = 'Someone else has changed this since your list loaded, so nothing was deleted.'; _refuseOnCall = 2;
        try { await bulkDelete(ticked); } finally { _refuseDelete = null; }
        const chunkOf = (/** @type {string} */ id) => _handed.findIndex(c => c.some((/** @type {any} */ x) => (typeof x === 'string' ? x : x.id) === id));
        assert.equal(chunkOf('r199'), chunkOf('r199-old'), 'a ticked row and the copy it hides were sent in different chunks');
        assert.ok(!_deleted.includes('r199'), 'the row was deleted while the copy it hides stayed behind');
        assert.match(el('listFeedback').textContent, /Deleted 199 of 200 before it stopped/);
    });

    test('a list of several chunks is checked WHOLE first: something already changed refuses it before any chunk', async () => {
        _staleVerdict = 'Someone else has changed this since your list loaded, so nothing was deleted.';
        await bulkDelete(many(450));
        assert.deepEqual(_deleted, [], 'a chunk was deleted although the list was already known to be stale');
        assert.deepEqual(_handed, []);
        assert.match(el('listFeedback').textContent, /nothing was deleted/);
    });
});

// WHAT A DELETE COMPARES IS WHAT THE PERSON SAW (v25.89)
describe('8b. both controls hand the store the rows as they were SHOWN', () => {
    test('the row ✕ — the record, not just its id, captured at the press', async () => {
        const row = { id: 'm_2026-06-16_G.%20Miller', memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL', source: 'manual' };
        _rows = [row];
        const target = rowControl('btn-delete', row.id);
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // arms
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // deletes
        assert.deepEqual(_handed, [[row]]);
    });

    test('Delete selected', async () => {
        const row = { id: 'a', memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL', source: 'manual' };
        _rows = [row];
        await bulkDelete(['a']);
        assert.deepEqual(_handed, [[row]]);
    });
});

// THE WHOLE-APP CHECK (10 Nov 2026): what the list may say about an unread member, the order it is
// in, the toolbar after a render, a refusal's wording, the month default, the fade, and a stored date
// printed into markup. Each case below fails on the code before the fix.

/** Arm and then press a row's ✕, as two taps reach the delegated listener. @param {string} id */
async function rowDelete(id) {
    const target = rowControl('btn-delete', id);
    for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // arms
    for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });   // deletes
}
/** The dates of the rendered rows, top to bottom, read out of each card's markup. */
const renderedDates = () => el('overrideTableBody')._kids.map((/** @type {any} */ c) => /data-date="([^"]*)"/.exec(c.innerHTML)?.[1]);

// A row's three controls say the date in words, as the row shows it — a screen reader read "2026-09-03"
// (whole-app review, 24 Nov 2026). The data-date stays ISO: it is what the click handlers read.
test('a row\'s Select, Edit and Delete name the day in words, never the stored ISO date', () => {
    // The page hands in `formatDisplay` (admin-app.js); this stands in for its words.
    setup({ isAdmin: true, formatDate: (/** @type {string} */ s) => (s === '2026-09-03' ? '3 September 2026' : s) });
    selectMember('S. Siexample');
    _rows = [THEIRS[0]];
    renderTable();
    const html = el('overrideTableBody')._kids.map((/** @type {any} */ c) => c.innerHTML).join('');
    for (const what of ['Select', 'Edit', 'Delete']) assert.match(html, new RegExp(`aria-label="${what} S\\. Siexample 3 September 2026"`), what);
    assert.doesNotMatch(html, /aria-label="[^"]*2026-09-03/);
    assert.match(html, /data-date="2026-09-03"/);
});

describe('9. an empty list for a member whose records were never read says so', () => {
    test('still loading: the loading state, never "No recorded changes"', () => {
        setup({ isAdmin: true });
        selectMember('S. Siexample');
        _rows = [...MINE];          // the cache holds somebody else
        _authority = false;         // S. Siexample's read has not landed
        renderTable();
        assert.doesNotMatch(el('overrideTableBody').innerHTML, /No recorded changes/);
        assert.match(el('overrideTableBody').innerHTML, /Loading saved changes/);
        assert.equal(el('listCount').textContent, 'Loading…', 'not "0 saved changes"');
        assert.equal(el('overridesCountChip').textContent, '');
    });

    // READ BEFORE, AND THE RE-READ FAILED: the list stays, and says it may be old at every redraw (a month picked, a save), until a read works.
    for (const empty of [false, true]) test(`a list whose re-read failed stays, and says it may be out of date at each redraw${empty ? ' (nothing recorded)' : ''}`, () => {
        setup({ isAdmin: true });
        selectMember('S. Siexample');
        _rows = empty ? [] : [{ id: 'x1', memberName: 'S. Siexample', date: '2026-12-01', type: 'annual_leave', value: 'AL', source: 'manual' }];
        _loadFailed = true;
        /** @type {string[]} */ const over = [];
        const body = el('overrideTableBody');
        body.insertAdjacentHTML = (/** @type {string} */ _at, /** @type {string} */ html) => { over.push(html); };
        const said = () => (empty ? body.innerHTML : over.splice(0).join(''));
        for (let i = 0; i < 2; i++) { renderTable(); assert.match(said(), /may be out of date.*data-retry="member"/s); }
        _loadFailed = false;
        renderTable();
        assert.doesNotMatch(said(), /out of date/);
    });

    test('a failed read says so, and its Try again asks for THAT member', async () => {
        setup({ isAdmin: true });
        selectMember('S. Siexample');
        _authority = false; _loadFailed = true;
        renderTable();
        assert.match(el('overrideTableBody').innerHTML, /Couldn’t load saved changes\./);
        assert.equal(el('listCount').textContent, 'Error');
        const target = domFrom(el('overrideTableBody').innerHTML).document.querySelector('.card-retry-btn');
        assert.match(el('overrideTableBody').innerHTML, /<button type="button" class="btn-action btn-secondary card-retry-btn" data-retry="member">Try again<\/button>/,
            'a real button, as the Operations cards draw it: Enter and Space click it');
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target });
        assert.deepEqual(_loads, [{ everyone: false, member: 'S. Siexample' }]);
        // …and after a failed ALL-STAFF read, whose words the store draws, it asks for everybody again.
        const all = domFrom(unreadListHtml('error', true)).document.querySelector('.card-retry-btn');
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn({ target: all });
        assert.deepEqual(_loads.at(-1), { everyone: true, member: 'S. Siexample' });
    });

    test('the lasting case: All staff tapped again after both reads failed keeps the failure and its Retry', async () => {
        // The second tap ASKS AGAIN (block 5: it once turned the list "off" instead), and every redraw while
        // the reads fail is still the member's failure with its Retry, never "No recorded changes".
        setup({ isAdmin: true });
        selectMember('S. Siexample');
        _authority = false; _loadFailed = true; _coversAll = false;
        await fire('showAllOverridesBtn', 'click');    // on: starts a collection read (which fails)
        renderTable();                                 // the store redraws on its failure
        await fire('showAllOverridesBtn', 'click');    // the label still says All staff: read again
        renderTable();                                 // which fails too
        assert.deepEqual(_loads, [{ everyone: true }, { everyone: true }]);
        assert.doesNotMatch(el('overrideTableBody').innerHTML, /No recorded changes/);
        assert.match(el('overrideTableBody').innerHTML, /Try again/);
    });

    test('a member who HAS been read and has nothing still gets the empty sentence', () => {
        setup({ isAdmin: true });
        selectMember('S. Siexample');
        renderTable();
        assert.match(el('overrideTableBody').innerHTML, /No recorded changes yet for S\. Siexample/);
    });

    test('rows a capped all-staff read left in the cache are still listed', () => {
        setup({ isAdmin: false, isManager: false });
        selectMember('S. Siexample');
        _rows = [...THEIRS]; _authority = false;
        renderTable();
        assert.equal(el('listCount').textContent, '3 saved changes');
    });

    // THE CAP NOTE NAMES THE CAPPED READ, NOT THE PAGE (records audit B1, 16 Dec 2026). The store's flag is set by
    // an all-staff read and never reset by a member's, which is uncapped and complete.
    const CAP_NOTE = ' — showing the 400 most recent; older changes aren’t listed';
    test('a member read on their own after a capped All staff: their complete list carries no cap note', () => {
        setup({ isAdmin: true });
        selectMember('G. Miller');
        _rows = [...MINE, ...THEIRS]; _truncated = true;   // the All staff read hit the cap; G. Miller was read uncapped
        renderTable();
        assert.equal(el('listCount').textContent, '2 saved changes', 'a complete one-member list was called partial');
        assert.equal(el('overridesCountChip').textContent, '2', 'and the chip said "2+"');
    });

    test('...while the All-staff list, and a member known only from the capped read, keep it', async () => {
        setup({ isAdmin: true });
        selectMember('G. Miller');
        _rows = [...MINE, ...THEIRS]; _truncated = true;
        await fire('showAllOverridesBtn', 'click');
        assert.equal(el('listCount').textContent, `5 saved changes (all staff)${CAP_NOTE}`);
        assert.equal(el('overridesCountChip').textContent, '5+');

        setup({ isAdmin: true });
        selectMember('S. Siexample');
        _rows = [...THEIRS]; _truncated = true; _authority = false;   // never read on their own: what the cap kept
        renderTable();
        assert.equal(el('listCount').textContent, `3 saved changes${CAP_NOTE}`);
        assert.equal(el('overridesCountChip').textContent, '3+');
    });
});

describe('10. the list is newest first, whatever order the cache is in', () => {
    test('a member\'s read, which arrives in id order, is listed by date', () => {
        setup({ isAdmin: false, isManager: false });    // "All months": nothing filtered away
        selectMember('G. Miller');
        _rows = ['2026-09-02', '2026-11-20', '2026-01-05', '2026-10-01'].map(d => change('G. Miller', d));
        renderTable();
        assert.deepEqual(renderedDates(), ['2026-11-20', '2026-10-01', '2026-09-02', '2026-01-05']);
    });

    test('everybody\'s rows on one date are in name order, and the cache itself is not reordered', async () => {
        setup({ isAdmin: true });
        selectMember('G. Miller');
        _rows = [change('S. Siexample', '2026-09-01'), change('A. Adams', '2026-09-01'), change('G. Miller', '2026-09-03')];
        const before = _rows.map(o => o.id);
        await fire('showAllOverridesBtn', 'click');
        assert.deepEqual(renderedDates(), ['2026-09-03', '2026-09-01', '2026-09-01']);
        assert.match(el('overrideTableBody')._kids[1].innerHTML, /A\. Adams/);
        assert.deepEqual(_rows.map(o => o.id), before, 'sorting the cache in place would reorder every other reader');
    });
});

describe('11. the toolbar starts again with every render', () => {
    test('an emptying bulk delete leaves no live "Delete selected" and no ticked "Select all"', async () => {
        selectMember('G. Miller');
        el('bulkDeleteBtn').style.display = 'inline-block';   // shown, as ticking rows shows it
        el('selectAllOverrides').checked = true;
        await bulkDelete(['only-row']);
        assert.match(el('overrideTableBody').innerHTML, /No recorded changes yet/, 'premise: the delete emptied the list');
        assert.equal(el('bulkDeleteBtn').style.display, 'none');
        assert.equal(el('selectAllOverrides').checked, false);
        assert.equal(/** @type {any} */ (el('selectAllOverrides'))._label.hidden, true, 'nothing listed, so nothing to select');
    });

    test('a re-render with rows left takes "Select all" out of its dash state', () => {
        setup({ isAdmin: false, isManager: false });
        selectMember('G. Miller');
        _rows = [...MINE];
        el('selectAllOverrides').indeterminate = true;   // one of two ticked…
        renderTable();                                     // …and the rows were rebuilt
        assert.equal(el('selectAllOverrides').indeterminate, false);
        assert.equal(/** @type {any} */ (el('selectAllOverrides'))._label.hidden, false);
    });
});

describe('12. a refused delete is not blamed on the connection', () => {
    const REFUSED = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

    // The bulk delete's signed-out stop is block 0's; ONE ROW's has its own line (`_deleteRow`), and with it deleted
    // every suite stayed green (test audit, 22 Dec 2026). The premise is the control: signed in, the press deletes.
    test('the row ✕ with nobody signed in says "signed out" and sends nothing', async () => {
        let commits = 0;
        _rows = [change('G. Miller', '2026-09-01')];
        _commit = async () => { commits++; };
        await rowDelete('G. Miller-2026-09-01');
        assert.equal(commits, 1, 'premise: signed in, this press deletes');
        _rows = [change('G. Miller', '2026-09-01')];
        _mockAuth.currentUser = null;
        await rowDelete('G. Miller-2026-09-01');
        assert.equal(commits, 1, 'a delete was sent with nobody signed in');
        assert.match(el('listFeedback').textContent, /You’ve been signed out — please sign in again\./);
    });

    test('the row ✕', async () => {
        _rows = [change('G. Miller', '2026-09-01')];
        _commit = async () => { throw REFUSED(); };
        await rowDelete('G. Miller-2026-09-01');
        assert.match(el('listFeedback').textContent, /Couldn’t delete — you may have been signed out/);
        assert.doesNotMatch(el('listFeedback').textContent, /connection/);
    });

    test('Delete selected, whole and part-way', async () => {
        _commit = async () => { throw REFUSED(); };
        await bulkDelete(['a']);
        assert.match(el('listFeedback').textContent, /Couldn’t delete those changes — you may have been signed out/);
        let n = 0;
        _commit = async () => { if (++n === 2) throw REFUSED(); };
        await bulkDelete(Array.from({ length: 250 }, (_, i) => `r${i}`));
        assert.match(el('listFeedback').textContent, /Deleted 200 of 250 before it stopped — the rest are still listed\. You may have been signed out/);
    });

    test('an ordinary failure still points at the connection', async () => {
        _commit = async () => { throw new Error('network'); };
        await bulkDelete(['a']);
        assert.match(el('listFeedback').textContent, /check your connection/);
    });
});

describe('13. every member starts on this month, as the Tip says', () => {
    test('a member with nothing this month does not take the default away from the next one', () => {
        setup({ isAdmin: true });
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const chosen = () => el('overridesMonthFilter')._kids.find((/** @type {any} */ o) => o.selected)?.value ?? '';
        _rows = [change('G. Miller', '2025-01-05'), change('S. Siexample', `${ym}-05`)];
        selectMember('G. Miller');
        resetTableMemberFilter();
        assert.equal(chosen(), '', 'premise: nothing this month for the first member, so "All months"');
        selectMember('S. Siexample');
        resetTableMemberFilter();
        assert.equal(chosen(), ym, 'the next member starts on this month again');
        // …and the month is a filter, not only a label: an older change is off the list until it is asked for.
        _rows.push(change('S. Siexample', '2025-01-05'));
        el('overridesMonthFilter').value = ym;   // this select's value does not follow its options
        renderTable();
        assert.equal(el('listCount').textContent, '1 saved change');
        el('overridesMonthFilter').value = '';
        renderTable();
        assert.equal(el('listCount').textContent, '2 saved changes');
    });
});

describe('14. one fade per feedback line', () => {
    // Its OWN clock, as block 1c's re-arm case has: run after that case, the file-wide fake clock no
    // longer fires the fade, and this passed with the guard deleted — vacuous, and only in a full run.
    test('a refusal three seconds after a delete is still showing when the delete\'s fade comes due', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _rows = [change('G. Miller', '2026-09-01'), change('G. Miller', '2026-09-02')];
        await rowDelete('G. Miller-2026-09-01');                      // t=0: deleted, its fade due at 6s
        assert.equal(el('listFeedback').className, 'list-feedback success');
        t.mock.timers.tick(3000);
        _refuseDelete = 'Someone else has changed this since your list loaded, so nothing was deleted.';
        try { await rowDelete('G. Miller-2026-09-02'); } finally { _refuseDelete = null; }   // t=3s: refused
        t.mock.timers.tick(3500);                                     // t=6.5s: the first fade is due
        assert.equal(el('listFeedback').className, 'list-feedback error', 'the refusal was taken down by the earlier fade');
        t.mock.timers.tick(10_000);
        assert.equal(el('listFeedback').className, 'list-feedback error', 'and an error has no fade of its own');
    });

    test('premise: a success on its own does fade', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _rows = [change('G. Miller', '2026-09-01')];
        await rowDelete('G. Miller-2026-09-01');
        t.mock.timers.tick(6000);
        assert.equal(el('listFeedback').className, 'list-feedback', 'the clock this block relies on must fire');
    });
});

describe('15. a stored date is escaped where the row prints it', () => {
    test('markup in a date reaches the page as text', () => {
        setup({ isAdmin: false, isManager: false });
        selectMember('G. Miller');
        _rows = [{ id: 'x', memberName: 'G. Miller', date: '<img src=x>', type: 'annual_leave', value: 'AL', source: 'manual' }];
        renderTable();
        assert.doesNotMatch(el('overrideTableBody')._kids[0].innerHTML, /<img/);
    });
});

describe('15a. one row a day: what is in force', () => {
    test('a roster PDF’s entry under a hand change is not listed until that change goes; another day’s, or another person’s, is', () => {
        setup({ isAdmin: true, isManager: false });
        selectMember('G. Miller');
        const pdf = (/** @type {string} */ date, name = 'G. Miller') => ({ id: `pdf-${name}-${date}`, memberName: name, date, type: 'shift', value: '06:20-14:20', source: 'roster_import' });
        const hand = { id: 'hand', memberName: 'G. Miller', date: '2026-09-01', type: 'annual_leave', value: 'AL', source: 'manual' };
        const listed = () => el('overrideTableBody')._kids.map((/** @type {any} */ c) => /data-id="([^"]*)"/.exec(c.innerHTML)?.[1]);
        _rows = [pdf('2026-09-01'), hand, pdf('2026-09-02'), pdf('2026-09-01', 'Q. Example')];
        renderTable();
        assert.deepEqual(listed(), ['pdf-G. Miller-2026-09-02', 'hand']);
        _rows = _rows.filter(r => r !== hand);
        renderTable();
        assert.deepEqual(listed(), ['pdf-G. Miller-2026-09-02', 'pdf-G. Miller-2026-09-01'], 'the change deleted, the PDF’s entry is the day again');
    });
});

describe('15b. an Other day is listed by its word, as the save receipt names it', () => {
    test('"Training RDW 09:00-17:00" and "Meeting 10:00-14:00", never TRG or MEET', () => {
        setup({ isAdmin: false, isManager: false });
        selectMember('Q. Example');
        _rows = [
            { id: 'a', memberName: 'Q. Example', date: '2026-09-02', type: 'other', value: 'TRG RDW 09:00-17:00', source: 'manual' },
            { id: 'b', memberName: 'Q. Example', date: '2026-09-01', type: 'other', value: 'MEET 10:00-14:00', source: 'roster_import' },
        ];
        renderTable();
        const values = el('overrideTableBody')._kids.map((/** @type {any} */ c) =>
            /<span class="oc-value">((?:[^<]|<span class="keep-whole">[^<]*<\/span>)*)<\/span>/.exec(c.innerHTML)?.[1]);
        assert.deepEqual(values.map(v => v?.replace(/<[^>]*>/g, '')), ['Training RDW 09:00-17:00', 'Meeting 10:00-14:00']);
        // …AND ITS HOURS ARE ONE PIECE ON A LINE (polish, 29 Nov 2026): at 320px the row read "Training 09:00-" / "17:00".
        assert.deepEqual(values.map(v => /<span class="keep-whole">([^<]*)<\/span>/.exec(v ?? '')?.[1]), ['09:00-17:00', '10:00-14:00']);
    });
});

// 16 · THE WEEK GRID FOLLOWS THE PAGE'S OWN DELETE (Nov 2026, review)
// Both controls used to leave the week grid alone whenever a change was staged there, so a row went on
// comparing with a record this page had just deleted, and the week's next Save refused the admin's own
// work as "Someone else has changed …". Each now hands the week what it deleted (`onOwnWrite`,
// admin-own-write.js, which is unit-tested and driven in e2e/admin-saves.spec.js); what only this file can see is
// that each control HANDS it the right rows — after the cache has dropped them — and says what came back.
describe('16. the week grid follows the page\'s own delete, and a cleared change is named', () => {
    const LINE = 'Your unsaved change to Tue 1 Sep in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.';

    test('the row ✕ hands the week the rows it deleted, as SHOWN — the older copy too — once the cache has dropped them', async () => {
        _rows = [change('G. Miller', '2026-09-01')];
        await rowDelete('G. Miller-2026-09-01');
        assert.deepEqual(_ownWrites, [[change('G. Miller', '2026-09-01')]]);
        assert.deepEqual(_removed, [['G. Miller-2026-09-01']], 'premise: the cache dropped it');
        assert.deepEqual(_order, ['week', 'afterSave'], 'after the week, `onAfterSave` asks whether anything is still staged');
    });

    test('what a colleague had already deleted is not put back by the Undo, from the ✕ or the ticked rows', async () => {
        _rows = [change('G. Miller', '2026-09-01'), change('G. Miller', '2026-09-02')];
        _goneFirst = new Set(['G. Miller-2026-09-01']);
        try {
            await bulkDelete(['G. Miller-2026-09-01', 'G. Miller-2026-09-02']);
            assert.deepEqual(_undos.at(-1)?.removed.map((/** @type {any} */ o) => o.date), ['2026-09-02']);
            await rowDelete('G. Miller-2026-09-01');
            assert.deepEqual(_undos.at(-1)?.removed, []);
        } finally { _goneFirst = new Set(); }
    });

    test('a change it cleared is named on the line, which then stays until the next message', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _rows = [change('G. Miller', '2026-09-01')];
        _clears = () => ['2026-09-01'];
        await rowDelete('G. Miller-2026-09-01');
        assert.equal(el('listFeedback').textContent, `✓ Deleted 2026-09-01 (Annual Leave) for G. Miller. ${LINE}`);
        t.mock.timers.tick(10_000);
        assert.equal(el('listFeedback').className, 'list-feedback success', 'the line faded before it could be read');
        assert.equal(el('listFeedback').getAttribute('aria-live'), 'polite', 'the foot does not name it, so it is heard here');
    });

    test('Delete selected hands the week every row it deleted, and names what it cleared', async () => {
        _rows = [change('G. Miller', '2026-09-01'), change('G. Miller', '2026-09-02')];
        _clears = () => ['2026-09-01'];
        await bulkDelete(['G. Miller-2026-09-01', 'G. Miller-2026-09-02']);
        assert.deepEqual(_ownWrites, [[change('G. Miller', '2026-09-01'), change('G. Miller', '2026-09-02')]]);
        assert.equal(el('listFeedback').textContent, `✓ Deleted 2 saved changes. ${LINE}`);
    });

    test('a ticked delete that stops part way hands the week only what landed, and still names what it cleared', async () => {
        // One member each, so no two rows are copies of one day and the chunks are simply 200, 200 and 50.
        const many = Array.from({ length: 450 }, (_, i) => ({ ...change(`M${i}`, '2026-09-01'), id: `r${i}` }));
        _rows = many;
        let n = 0;
        _commit = async () => { if (++n === 2) throw new Error('network'); };
        _clears = () => ['2026-09-01'];
        await bulkDelete(many.map(r => r.id));
        assert.deepEqual(_ownWrites, [many.slice(0, 200)], 'the week was handed rows that are still on the server');
        assert.match(el('listFeedback').textContent, /^⚠ Deleted 200 of 450 before it stopped — the rest are still listed\. .* Your unsaved change to Tue 1 Sep in Change a Shift was cleared/);
    });

    test('a refused delete hands the week nothing: nothing changed', async () => {
        _rows = [change('G. Miller', '2026-09-01')];
        _refuseDelete = 'Someone else has changed this since your list loaded, so nothing was deleted.';
        try { await rowDelete('G. Miller-2026-09-01'); await bulkDelete(['G. Miller-2026-09-01']); } finally { _refuseDelete = null; }
        assert.deepEqual(_ownWrites, []);
    });
});

// 17 · A DELETE THAT LOWERS AN ALLOWANCE ASKS FIRST (review, Nov 2026)
// Deleting a worked Boxing Day here took back its day in lieu and left the balance below zero without a
// word, where the week grid asks. Both controls now ask the grid's planner BEFORE deleting anything, raise
// its bar in its words, and delete only on "Save anyway". Invented member: the planner is the mock above.
describe('17. a delete that would leave somebody over their allowance raises the bar first', () => {
    const worked = { id: 'bx', memberName: 'Q. Example', date: '2026-12-26', type: 'rdw', value: '06:00-14:00', source: 'manual' };
    const OVER = { headline: 'Q. Example will be 1 day over their 2027 annual leave allowance', detail: '33 days used of 32 allowed in 2027' };

    test('the ✕ asks the planner about the row as SHOWN, raises its bar, and deletes nothing until "Delete anyway"', async () => {
        _rows = [worked];
        _overage = OVER;
        await rowDelete('bx');
        assert.equal(_handed.length, 0, 'nothing reached the store');
        assert.deepEqual(_planned.map(p => p.rows), [[worked]], 'the planner was asked about the row as shown');
        assert.equal(_planned[0].overrides, _rows, 'against every record the page holds');
        assert.ok(_planned[0].members.some((/** @type {any} */ m) => m.name));
        _authority = false;
        try { assert.equal(_planned[0].isRead('Q. Example'), false, 'nobody is asked about leave this page has not read'); } finally { _authority = true; }
        assert.deepEqual(_bars.map(b => [b.msg, b.sub, b.yes]), [[OVER.headline, OVER.detail, 'Delete anyway']]);
        _rows = [];                // a read landed under the bar, and the row has left the page
        await _bars[0].resume();   // "Delete anyway"
        assert.deepEqual(_deleted, ['bx'], 'the answer deletes it, without asking again');
        assert.equal(_bars.length, 1);
        assert.match(el('listFeedback').textContent, /^✓ Deleted 2026-12-26 .*for Q\. Example/);
    });

    test('Delete selected asks the same, about every ticked row, before deleting any', async () => {
        _rows = [worked, change('Q. Example', '2027-03-02')];
        _overage = OVER;
        await bulkDelete(['bx', 'Q. Example-2027-03-02']);
        assert.equal(_handed.length, 0, 'nothing reached the store');
        assert.deepEqual(_planned.map(p => p.rows.map((/** @type {any} */ r) => r.id)), [['bx', 'Q. Example-2027-03-02']]);
        assert.equal(_bars.length, 1);
        await _bars[0].resume();
        assert.deepEqual(_deleted, ['bx', 'Q. Example-2027-03-02']);
        assert.match(el('listFeedback').textContent, /^✓ Deleted 2 saved changes/);
    });

    // The answer is to the question ASKED: what was on screen at the first press, so a colleague's
    // change that reached this page while the bar was open is compared against, and refused, rather
    // than silently becoming what "Delete anyway" deletes (review, 21 Nov 2026).
    test('"Delete anyway" compares the server with the row as it was ASKED about, from both controls', async () => {
        const later = { ...worked, value: '07:00-15:00' };
        _rows = [worked]; _overage = OVER;
        await rowDelete('bx');
        _rows = [later];   // a colleague's change arrives while the bar is open
        await _bars[0].resume();
        assert.deepEqual(_handed, [[worked]], 'the row ✕ compared what it asked about');

        _handed = []; _bars.length = 0;
        _rows = [worked];
        await bulkDelete(['bx']);
        _rows = [later];
        await _bars[0].resume();
        assert.deepEqual(_handed, [[worked]], 'Delete selected compared what it asked about');
    });

    // The clerks' figures unread: the planner is told, as the week grid's save tells it, so a day in lieu taken
    // back with room on the app's own figure is still asked about (admin-al-week-save.test.mjs holds the rule).
    test('both controls ask the planner on the clerks\' figures as the page holds them', async () => {
        _rows = [worked, change('Q. Example', '2027-03-02')];
        _figures.state = 'checking'; _figures.held = false;
        await rowDelete('bx');
        _figures.state = 'stale'; _figures.held = true;
        await bulkDelete(['Q. Example-2027-03-02']);
        assert.deepEqual(_planned.map(p => [p.figuresUnchecked, p.figuresLastChecked]), [[true, false], [true, true]]);
        _planned.length = 0; _figures.state = 'loaded';
        await rowDelete('Q. Example-2027-03-02');
        assert.deepEqual(_planned.map(p => p.figuresUnchecked), [false], "only 'loaded' is trusted");
    });

    test('the bar it raises is asked again on new figures: each control hands its own question as the re-check', async () => {
        _rows = [worked, change('Q. Example', '2027-03-02')];
        _overage = OVER; _figures.state = 'unchecked';
        await rowDelete('bx');
        await bulkDelete(['bx', 'Q. Example-2027-03-02']);
        assert.equal(_bars.length, 2);
        _planned.length = 0; _figures.state = 'loaded'; _overage = null;
        assert.equal(_bars[0].recheck(), null, 'the row\'s re-check answers on the figures held now');
        assert.equal(_bars[1].recheck(), null);
        assert.deepEqual(_planned.map(p => [p.rows.map((/** @type {any} */ r) => r.id), p.figuresUnchecked]),
            [[['bx'], false], [['bx', 'Q. Example-2027-03-02'], false]], 'about the rows it asked about, as they were shown');
        assert.equal(_handed.length, 0, 'a re-check deletes nothing');
    });

    test('CONTROL: a delete the planner finds no question in goes ahead as before, with no bar', async () => {
        _rows = [worked];
        await rowDelete('bx');
        assert.equal(_planned.length, 1, 'it was asked');
        assert.deepEqual(_bars, []);
        assert.deepEqual(_deleted, ['bx']);
    });
});

// 18. THE TICKS GO WITH THE RECORDS ACROSS A REBUILD (records audit M35, 16 Dec 2026)
// `renderTable` runs whenever a load or a write lands; a rebuild that dropped the ticks threw away a selection
// and an armed "Delete N?". Only e2e/admin-saves.spec.js held this; the re-tick by id is driven here.
describe('18. a rebuild of the list keeps the rows that were ticked', () => {
    test('the ticked rows are ticked again by id, and a row that went is not', () => {
        setup({ isAdmin: false, isManager: false });   // "All months": nothing filtered away
        selectMember('G. Miller');
        _rows = [...MINE];
        renderTable();
        _checked = [row(MINE[0].id), row('gone-id')];   // one listed row ticked, and one since deleted
        renderTable();
        assert.deepEqual(_checked.map(b => b.dataset.id), [MINE[0].id], 'the selection did not survive the rebuild');
        assert.equal(el('bulkDeleteBtn').style.display, 'inline-block', 'Delete selected went with it');
    });
});

// 19. THE LIST'S OTHER CONTROLS, AND THE KEYBOARD AFTER A DELETE (24 Dec 2026)
// The page's edit handler was a stand-in nobody read, Select all was only ever ticked, and focus after a delete was
// seen in the browser alone: each line could go with this file green.
describe('19. the edit button, Select all, and where the keyboard goes', () => {
    test('a row\'s ✎ hands the page that press, and deletes nothing', async () => {
        const e = { target: rowControl('btn-edit', 'a') };
        for (const fn of el('overrideTableBody')._on.click ?? []) await fn(e);
        assert.deepEqual([_edits.length, _edits[0] === e, _deleted.length], [1, true, 0]);
    });

    test('Select all ticks every row, and unticking it unticks them', async () => {
        setup({ isAdmin: false, isManager: false });
        selectMember('G. Miller');
        _rows = [...MINE];
        renderTable();
        const boxes = [{ dataset: { id: 'a' }, checked: false }, { dataset: { id: 'b' }, checked: false }];
        const body = el('overrideTableBody'), real = body.querySelectorAll;
        body.querySelectorAll = (/** @type {string} */ sel) => (sel === '.row-select' ? boxes : sel === '.row-select:checked' ? boxes.filter(b => b.checked) : []);
        try {
            for (const on of [true, false]) {
                el('selectAllOverrides').checked = on;
                await fire('selectAllOverrides', 'change');
                assert.deepEqual(boxes.map(b => b.checked), [on, on]);
                assert.equal(el('bulkDeleteBtn').style.display, on ? 'inline-block' : 'none');
            }
        } finally { body.querySelectorAll = real; }
    });

    test('a delete from the keyboard moves it on: to the ✕ now in that place, or to the line saying what happened', async () => {
        _rows = [change('G. Miller', '2026-09-01')];
        const btn = makeEl('row-delete-key'); btn.dataset.id = 'G. Miller-2026-09-01';
        const next = { focused: 0, focus() { this.focused++; } };
        const body = el('overrideTableBody'), real = body.querySelectorAll;
        body.querySelectorAll = (/** @type {string} */ sel) => (sel === '.btn-delete' ? (_deleted.length ? [next] : [btn, next]) : sel === '.row-select:checked' ? _checked : []);
        const press = async () => { for (const fn of body._on.click ?? []) await fn({ target: { closest: (/** @type {string} */ s) => (s === '.btn-delete' ? btn : null) } }); };
        try {
            btn.focus(); await press(); await press();
            assert.deepEqual([_deleted.length, next.focused], [1, 1], 'the row went, and the ✕ below it has the keyboard');
        } finally { body.querySelectorAll = real; }

        el('bulkDeleteBtn').focus();
        await bulkDelete(['a', 'b']);
        assert.equal(/** @type {any} */ (fakeDocument).activeElement, el('listFeedback'), 'Delete selected has gone from the screen');
    });
});

// A manager's page opens on nobody (Admin audit, 27 Dec 2026), and the list then said "No recorded changes yet", which it
// had not looked for, or stood on "Loading…" for ever.
describe('20. nobody chosen is not "no changes"', () => {
    for (const [who, opts, words] of /** @type {Array<[string, any, RegExp]>} */ ([
        ['a manager is told to choose a name', { isManager: true }, /Choose a name in Change a Shift first\./],
        ['a member no longer on the roster, who cannot, is not', { isAdmin: false, isManager: false }, /Not available for this account\./],
    ])) {
        test(who, () => {
            setup(opts);
            selectMember('');
            _rows = [...MINE, ...THEIRS];
            renderTable();
            assert.match(el('overrideTableBody').innerHTML, words);
            assert.deepEqual([el('listCount').textContent, el('overridesCountChip').textContent], ['', ''], 'a count of what was never asked for');
            assert.equal(renderedDates().length, 0, 'everybody\'s changes, listed under nobody\'s name');
            // …and the way to everybody's is there for whoever may take it, or a manager's page opened with none (27 Dec 2026).
            assert.equal(el('showAllOverridesBtn').hidden, !opts.isManager);
        });
    }

    test('a manager with nobody chosen can open All staff, and close it again (27 Dec 2026)', async () => {
        setup({ isAdmin: false, isManager: true });
        selectMember('');
        _rows = [...MINE, ...THEIRS];
        renderTable();
        assert.equal(el('showAllOverridesBtn').textContent, 'All staff');
        await fire('showAllOverridesBtn', 'click');
        assert.equal(el('listCount').textContent, '5 saved changes (all staff)');
        assert.equal(el('showAllOverridesBtn').textContent, 'Close all staff', 'there is no "this person" to go back to');
        await fire('showAllOverridesBtn', 'click');
        assert.match(el('overrideTableBody').innerHTML, /Choose a name in Change a Shift first\./);
        assert.deepEqual([el('showAllOverridesBtn').hidden, el('showAllOverridesBtn').textContent], [false, 'All staff']);
    });
});

// 21. ONE WRITE AT A TIME (27 Dec 2026): both deletes go through the page's `sendAlone`, here a page already sending.
describe('21. a delete while another change is still saving', () => {
    for (const [from, press] of /** @type {Array<[string, () => Promise<void>]>} */ ([
        ['the row ✕', async () => {
            const btn = domFrom('<button class="btn-delete" data-id="a">✕</button>').document.querySelector('button');
            for (let i = 0; i < 2; i++) for (const fn of el('overrideTableBody')._on.click) await fn({ target: btn });
        }],
        ['Delete selected', () => bulkDelete(['a', 'b'])],
    ])) {
        test(`${from} sends nothing, says so, and works once it is done`, async () => {
            let busy = true;
            setup({ sendAlone: async (/** @type {() => Promise<any>} */ write) => {
                if (busy) throw Object.assign(new Error('out'), { line: 'Another change is still saving — try again when it has finished.' });
                return write();
            } });
            selectMember('Q. Tester');
            _rows = [{ ...change('Q. Tester', '2026-09-01'), id: 'a' }, { ...change('Q. Tester', '2026-09-02'), id: 'b' }];
            await press();
            assert.deepEqual(_deleted, []);
            assert.equal(el('listFeedback').textContent, '⚠ Another change is still saving — try again when it has finished.');
            busy = false;
            await press();
            assert.ok(_deleted.includes('a'));
        });
    }
});

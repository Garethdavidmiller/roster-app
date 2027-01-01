// @lane unit
/**
 * admin-range-booking.test.mjs — THE SHARED SAVE PATH BEHIND ANNUAL LEAVE AND ABSENCE.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-range-booking.test.mjs
 *
 * `admin-range-booking.js` is the factory BOTH date-range cards are built from. It decides which member and which dates
 * reach `recordRangeOverrides` (tested next door), and owns every word shown when that write does not land: a perfect
 * writer called with the wrong member writes a perfectly valid override onto the wrong person.
 *
 * BY WHAT A WRONG ANSWER COSTS:
 *   A. WRITING THE WRONG DAYS: silent, as an override is a valid document whatever it says, and it surfaces weeks later as
 *      somebody's leave balance or a shift nobody is covering. The over-allowance check too: a veto that stops vetoing
 *      books leave nobody has, with the confirm bar never shown.
 *   B. A CONTROL THAT NEVER COMES BACK. The restore is in a `finally`, pinned before somebody moves it into the `catch`.
 *   C. WHAT THE ADMIN IS TOLD. The outcomes are NOT interchangeable. The one that matters most is `partialCommit`, a long
 *      range that failed after earlier chunks committed: a failure must never claim that did not happen.
 *
 * THE HARNESS. `admin-overrides.js` is mocked only because it imports the gstatic Firebase SDK. Everything else is REAL:
 *   · `roster-data.js`: the save looks a member up by name for the allowance check, which a fixture roster could fail unseen.
 *   · `getDateRange`, reached past its own mock via `?real`: it decides which dates the write receives. Only
 *     `buildRangePicker`, the widget, is stubbed.
 *   · `status-text.js`, so `setStatus`'s glyph split is exercised; the fake element composes `textContent` as the platform does.
 * The save handler is reached by FIRING THE REAL LISTENER the factory attaches: the point is the wiring.
 *
 * TEETH: mutation-verified; each mutation and what caught it is recorded beside the case it belongs to.
 */

import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// ── THE FAKE DOM ────────────────────────────────────────────────────────────────────────────────
// Created on demand so any id the factory reaches for exists and is inspectable.

/** @type {Record<string, any>} */
let _els = {};

function makeEl(/** @type {string} */ id) {
    /** @type {any[]} */ let kids = [];
    let own = '';
    const node = {
        id,
        value: '',
        innerHTML: '',
        className: '',
        disabled: false,
        // `textContent` COMPOSES over children, as the real DOM does. `setStatus` appends an aria-hidden span plus a
        // text node and rests on `textContent` reading the original string back; a fake storing a flat string would
        // pass against a setStatus that appended nothing at all.
        get textContent() { return own + kids.map((/** @type {any} */ k) => k.textContent).join(''); },
        set textContent(v) { own = String(v ?? ''); kids = []; },
        /** The appended children, so a test can see STRUCTURE (a nowrap span), not only the text. */
        get _kids() { return kids; },
        /** @type {Record<string, Function[]>} */ _on: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (this._on[t] ??= []).push(fn); },
        appendChild(/** @type {any} */ c) { if (c) kids.push(c); return c; },
        insertAdjacentHTML(/** @type {string} */ _where, /** @type {string} */ html) { this.innerHTML += html; },
        scrollIntoView() {},
        /** @type {Record<string, string>} */ _attrs: {},
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this._attrs[k] = String(v); },
        getAttribute(/** @type {string} */ k) { return this._attrs[k] ?? null; },
        /** What the platform's `click()` does: nothing on a DISABLED control (HTML), else every listener,
         *  synchronously — "Save anyway" presses Save this way (block N). */
        click() { if (node.disabled) return; for (const fn of node._on.click ?? []) fn({}); },
        /** Every element handed focus through `querySelector(...)?.focus()`, with the selector that
         *  found it — so a test can see a focus HAND-BACK after the block under it was rebuilt. */
        /** @type {{sel: string, opts: any}[]} */ _focused: [],
        querySelector(/** @type {string} */ sel) {
            return { focus: (/** @type {any} */ opts) => { node._focused.push({ sel, opts }); } };
        },
        /** Whether a fake element "sits inside" this one — set by a test through `_in`. */
        contains(/** @type {any} */ x) { return !!x && x._in === id; },
        ownerDocument: /** @type {any} */ (null),
    };
    node.ownerDocument = /** @type {any} */ (fakeDocument);
    return node;
}
const el = (/** @type {string} */ id) => (_els[id] ??= makeEl(id));

/** A detached node — enough for `setStatus`'s span and text node, and for the receipt's list.
 *  Its `textContent` COMPOSES over appended children, like `makeEl`'s: a receipt `<ul>` built from
 *  `<li>` nodes has to read back as its lines, or a test could not see the lines at all. */
const detached = (/** @type {string} */ text = '') => {
    /** @type {any[]} */ const kids = [];
    let own = String(text);
    return {
        get textContent() { return own + kids.map((/** @type {any} */ k) => k.textContent).join(''); },
        set textContent(v) { own = String(v ?? ''); kids.length = 0; },
        get _kids() { return kids; },
        className: '', setAttribute() {}, addEventListener() {},
        appendChild(/** @type {any} */ c) { if (c) kids.push(c); return c; },
    };
};
const fakeDocument = {
    getElementById: (/** @type {string} */ id) => _els[id] ?? null,
    createElement:  () => detached(),
    createTextNode: (/** @type {string} */ t) => detached(t),
};
global.document = /** @type {any} */ (fakeDocument);

// ── THE MOCKS ───────────────────────────────────────────────────────────────────────────────────

/** Every call the save made, so a test can read the PAYLOAD rather than a summary line. */
/** @type {any[]} */ let _writes = [];
/** What `recordRangeOverrides` does this time: a count, or a throw. */
/** @type {() => Promise<{workingCount:number}>} */
let _record = async () => ({ workingCount: 1 });

/** Dates the section treats as non-working (rest days), by ISO string. */
/** @type {Set<string>} */ let _restDays = new Set();
/** Whether `isWorkingDate` is the real rule rather than `_restDays` (block H). */
let _realWorkingDate = false;
const { isWorkingDate: realIsWorkingDate } = await import('../al-entitlement.js');
/** The stand-ins below answer for the member ON THE CARD alone (24 Dec 2026): they ignored the name they were asked
 *  about, so a plan drawn from another member's records, or on another's authority, passed every case here. */
/** @type {any} */ let _cardSelect = null;
const onCard = (/** @type {string} */ name) => !!name && name === _cardSelect?.value;
/** The member's overrides as `buildMemberDateMap` returns them — empty unless a test seeds one. */
/** @type {Map<string, any>} */ let _ovMap = new Map();
/** How many times the member's day map was built (block U: once per cache, not per hover). */
let _mapBuilds = 0;

mock.module('../admin-overrides.js', {
    namedExports: {
        recordRangeOverrides: async (/** @type {any} */ payload) => { _writes.push(payload); return _record(); },
        formatDisplay: (/** @type {string} */ iso) => iso,
        buildMemberDateMap: (/** @type {string} */ name) => { _mapBuilds++; return onCard(name) ? _ovMap : new Map(); },
        // Rest days come from `_restDays` — unless a block asks for the REAL rule (block H), which
        // knows a Sunday is never worked; the stand-in would count every Sunday as a working day.
        isWorkingDate: (/** @type {any} */ m, /** @type {string} */ iso, /** @type {any} */ map) =>
            _realWorkingDate ? realIsWorkingDate(m, iso, map) : !_restDays.has(iso),
        isSaveInFlight: () => _otherSaveInFlight,
        setSaveInFlight: (/** @type {boolean} */ on) => { _lockCalls.push(on); },
        hasOverrideAuthorityFor: (/** @type {string} */ name) => _authority && onCard(name),
        // admin-al.js reads every override for its allowance check; block H wires the real card, and
        // block N seeds a full year (`_allOv`) so the check has something to stop.
        getAllOverrides: () => _allOv,
    },
});
/** Every override the page holds, as `getAllOverrides` returns them — empty unless a block seeds some. */
/** @type {any[]} */ let _allOv = [];
/** v24.38: the page-wide write lock the range cards share with Change a Shift. */
let _otherSaveInFlight = false;
/** @type {boolean[]} */ let _lockCalls = [];
/** Whether the member's records have been READ, and whether their last read failed (block F). The
 *  store itself pulls the gstatic SDK, so its one answer this module asks is stood in for. */
let _authority = true;
/** @type {boolean|string} */ let _loadFailed = false;
mock.module('../admin-override-store.js', { namedExports: { loadFailedFor: (/** @type {string} */ name) => onCard(name) && _loadFailed, DELETE_REFUSED: 'overrides/delete-refused' } });

// The RULE that decides which dates are written stays real; only the widget is stubbed.
const { getDateRange: realGetDateRange } = await import('../admin-rangepicker.js?real');
/** Set by a test that needs to observe the picker being reset after a successful save. */
let _pickerResets = 0;
/** The options the factory built its picker with (`dayKinds`, block U), and how often it was redrawn. */
/** @type {any} */ let _pickerOpts = null;
let _pickerRefreshes = 0;
mock.module('../admin-rangepicker.js', {
    namedExports: {
        getDateRange: (/** @type {string} */ a, /** @type {string} */ b) => realGetDateRange(a, b),
        // The widget is stubbed, but `reset()` CLEARS BOTH INPUTS as the real one does (admin-rangepicker.js:
        // `fromInput.value = toInput.value = ''`): the post-save `updatePreview()` runs against a range that is now
        // empty, so a stub which kept the dates would report the button as live and hide the state this file asserts.
        buildRangePicker: (/** @type {string} */ _prefix, /** @type {any} */ opts) => {
            _pickerOpts = opts;
            return {
                reset: () => { _pickerResets++; el('alFrom').value = ''; el('alTo').value = ''; },
                // v28.49: the preview redraws the grid so each day wears its kind for the member on screen.
                refresh: () => { _pickerRefreshes++; },
            };
        },
    },
});

const { createRangeBookingSection } = await import('../admin-range-booking.js');
const { teamMembers, CONFIG } = await import('../roster-data.js');
const { inventedRow, serveInventedRows } = await import('../test-fixtures/invented-members.mjs');

/** INVENTED members on the real roster for the whole file, one on each week of the main line, and one who joins in October
 *  2026: a failing assertion prints the receipt, which names the member beside their leave or absence. */
const LINE = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ name: `Q. Example ${i + 1}`, currentWeek: i + 1 }));
const JOINER = inventedRow({ name: 'J. Oinerexample', startDate: new Date(2026, 9, 5) });
serveInventedRows(teamMembers, [...LINE, JOINER]);
const MEMBER = LINE[0].name;

/** The member `<select>` the factory is handed. Not looked up by id — it is injected. */
function memberSelect(/** @type {string} */ value) {
    return (_cardSelect = /** @type {any} */ ({ value, options: [{ value, selected: false }] }));
}

/**
 * Wire a section with sensible defaults, returning the handles a test needs.
 * Overrides are shallow-merged so a case states only the thing it is about.
 */
function wire(/** @type {any} */ over = {}) {
    // The factory resolves all five elements by id at wiring time, so they must EXIST first —
    // `getElementById` returning null is what the real page would never do.
    for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
    const sel = memberSelect(over.member ?? MEMBER);
    const calls = /** @type {Record<string, any[]>} */ ({ checked: [], asked: [], afterSave: [], atFoot: [], undo: [], jump: [] });
    const section = createRangeBookingSection({
        prefix: 'al',
        memberSelect: sel,
        syncMemberDisplay: () => {},
        populateMemberDropdown: () => {},
        previewClass: 'al-preview',
        overrideType: 'annual_leave',
        overrideValue: 'AL',
        savingLabel: 'Record Annual Leave',
        logLabel: 'AL',
        validateRange: () => null,
        // What each card's own projection answers, at its plainest: every day that is not a rest day is written.
        project: (/** @type {any} */ { dates }) => ({ writing: dates.filter((/** @type {string} */ d) => !_restDays.has(d)) }),
        renderReady: () => '<p>ready</p>',
        successFeedback: (/** @type {number} */ n, /** @type {string} */ m) => `✓ Recorded ${n} days for ${m}`,
        getCurrentUser: over.getCurrentUser ?? (() => 'A. Admin'),
        overageFor: (/** @type {any} */ ctx) => { calls.checked.push(ctx); return over.overage ?? null; },
        showALConfirm: (/** @type {any} */ q) => { calls.asked.push(q); },
        afterSave: () => { calls.afterSave.push(true); },
        offerUndo: (/** @type {string} */ line, /** @type {any} */ landed, /** @type {string} */ said) => { calls.atFoot.push([line, said]); calls.undo.push(landed); },
        showInChangeAShift: (/** @type {string} */ m, /** @type {string} */ d) => { calls.jump.push([m, d]); },
        ...(over.cfg ?? {}),
    });
    return { section, sel, calls };
}

/** Put a range on screen and refresh the preview, as the date listeners would. */
function setRange(/** @type {any} */ section, /** @type {string} */ from, /** @type {string} */ to) {
    el('alFrom').value = from;
    el('alTo').value   = to;
    section.updatePreview();
}

/** Fire the save button's real listener and await it. */
async function save() {
    for (const fn of _els.alSaveBtn?._on?.click ?? []) await fn({});
}

beforeEach(() => {
    _els = {};
    _writes = [];
    _restDays = new Set();
    _ovMap = new Map();
    _allOv = [];
    _pickerResets = 0;
    _pickerOpts = null;
    _pickerRefreshes = 0;
    _mapBuilds = 0;
    _record = async () => ({ workingCount: 1 });
    _otherSaveInFlight = false;
    _lockCalls = [];
    _authority = true;
    _loadFailed = false;
    _realWorkingDate = false;
    // A successful save fades its receipt after 7 s on a REAL timer, and nothing here waits for it
    // — so it held the process open after the last test, 7.3 s of wall for ~250 ms of tests (test
    // audit, 7 Nov 2026). Mocked, it is a fake timer the reset below throws away. Not
    // `--test-force-exit`, which has silently dropped tests in this repo.
    mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => { mock.timers.reset(); });

// A. WRITING THE WRONG DAYS

describe('writing the wrong days', () => {
    test('the write carries the member and the dates that are on screen', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        await save();

        assert.equal(_writes.length, 1);
        const w = _writes[0];
        assert.equal(w.memberName, MEMBER);
        // The DATES are the assertion that matters — a wrong range is the silent corruption.
        assert.deepEqual(w.dates, ['2026-10-05', '2026-10-06', '2026-10-07']);
        assert.equal(w.type,  'annual_leave');
        assert.equal(w.value, 'AL');
    });

    test('waits for a Change-a-Shift save still sending, and holds the page lock while it writes (v24.38)', async () => {
        // Both paths replace the same day's record; run together they left two documents for it.
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        _otherSaveInFlight = true;
        await save();
        assert.equal(_writes.length, 0, 'nothing written while the other save is in flight');
        _otherSaveInFlight = false;
        await save();
        assert.equal(_writes.length, 1);
        assert.deepEqual(_lockCalls, [true, false], 'the lock is taken for the write and always released');
    });

    test('a range EDITED after wiring is re-read at save time, not captured at wiring', async () => {
        // Teeth: hoisting `const dates = getDates()` out of the handler passes every other case in
        // this file — the first range written is the first range chosen — and books the wrong week
        // for anyone who corrects their dates before pressing Save.
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        setRange(section, '2026-11-02', '2026-11-03');
        await save();
        assert.deepEqual(_writes[0].dates, ['2026-11-02', '2026-11-03']);
    });

    test('`changedBy` is read at the CLICK, because the audit trail names a person', async () => {
        // The config documents `getCurrentUser` as a LIVE getter. Freezing it at wiring time records
        // whoever was signed in when the page loaded — on a shared station PC, the wrong person, on
        // a record whose whole purpose is to say who made the change.
        let who = 'First. Admin';
        const { section } = wire({ getCurrentUser: () => who });
        setRange(section, '2026-10-05', '2026-10-05');
        who = 'Second. Admin';
        await save();
        assert.equal(_writes[0].changedBy, 'Second. Admin');
    });

    const OVER = { headline: 'One over', detail: '33 of 32' };
    test('a booking over the allowance writes nothing, asks the bar, and leaves NO "Saving…" state behind', async () => {
        // Named by the external review, and not implied by "writes nothing": a check that had already
        // disabled the button and relabelled it would leave the AL confirm bar sitting above a dead
        // control — the member is asked to confirm and then cannot. The guard runs BEFORE the
        // Saving state is set, and this is what pins that ordering.
        const { section, calls } = wire({ overage: OVER });
        setRange(section, '2026-10-05', '2026-10-09');
        await save();
        assert.equal(_writes.length, 0);
        assert.deepEqual(calls.asked.map(q => [q.msg, q.sub]), [[OVER.headline, OVER.detail]]);
        const btn = el('alSaveBtn');
        // NOT `=== 'Record Annual Leave'`: the idle label is page markup, and the handler only
        // writes a label when it actually runs, so an untouched button reads empty here. The claim
        // is that it never entered the Saving state — which is what a dead control looks like.
        assert.doesNotMatch(btn.textContent, /Saving/, 'the veto path entered the Saving state');
        assert.equal(btn.disabled, false, 'the confirm bar must not be shown above a dead button');
    });

    test('a booking inside the allowance is checked once, and writes', async () => {
        // Without this the case above passes on a save path that is simply broken.
        const { section, calls } = wire();
        setRange(section, '2026-10-05', '2026-10-05');
        await save();
        assert.equal(_writes.length, 1);
        assert.deepEqual([calls.checked.length, calls.asked.length], [1, 0]);
    });

    test('no member and no dates each write nothing', async () => {
        const a = wire({ member: '' });
        setRange(a.section, '2026-10-05', '2026-10-06');
        await save();
        assert.equal(_writes.length, 0, 'no member selected');

        _els = {}; _writes = [];
        const b = wire();
        b.section.updatePreview();          // no range set at all
        await save();
        assert.equal(_writes.length, 0, 'no dates selected');
    });

    test('an end date BEFORE the start writes nothing', async () => {
        // The real getDateRange returns null here. A stub returning [] would make this pass for the
        // wrong reason, which is why the rule is imported past its own mock.
        const { section } = wire();
        setRange(section, '2026-10-09', '2026-10-05');
        await save();
        assert.equal(_writes.length, 0);
    });

    test('"Save anyway" that reaches an early return is spent: the next ordinary Save is asked again', async () => {
        const { section, sel, calls } = wire({ overage: OVER });
        setRange(section, '2026-10-05', '2026-10-06');
        await save();
        sel.value = '';                 // the member went under the bar: the press stops at the first guard
        calls.asked[0].resume();
        sel.value = MEMBER;
        await save();
        assert.equal(_writes.length, 0, 'a confirmation given for one press is not armed for the next');
        assert.equal(calls.asked.length, 2);
        calls.asked[1].resume();        // CONTROL: answered while Save can act, that press saves
        await new Promise(r => setImmediate(r));
        assert.equal(_writes.length, 1);
    });
});

// B. A CONTROL THAT NEVER COMES BACK

describe('a control that never comes back', () => {
    test('after a FAILED save the button is usable again', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        _record = async () => { throw new Error('nope'); };
        await save();

        const btn = el('alSaveBtn');
        assert.equal(btn.textContent, 'Record Annual Leave', 'the label must be restored');
        assert.equal(btn.disabled, false, 'a failed save must leave the range retryable');
    });

    test('the restore does not force `disabled` — updatePreview governs it', async () => {
        // A success CLEARS the range, so the correct end state is disabled-with-an-empty-preview.
        // A `finally` that set `disabled = false` outright would leave a live primary action over a
        // card with nothing selected.
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        await save();
        assert.equal(_pickerResets, 1, 'a successful save clears the range');
        assert.equal(el('alSaveBtn').disabled, true, 'no range selected ⇒ nothing to save');
    });

    test('while a save is HELD, a preview refresh does not re-arm Save, and a second tap writes nothing', async () => {
        // v24.26. updatePreview runs on a date change and on the page's own refresh (admin-app.js),
        // and it set `disabled` from the form alone — so during a slow save Save came back live under
        // its "Saving…" label. The held save's documents are not in the cache yet, so a second tap
        // booked every day again: leave counted twice.
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        /** @type {(v: any) => void} */ let release = () => {};
        _record = () => new Promise((r) => { release = r; });
        const first = save();
        await Promise.resolve();
        section.updatePreview();
        assert.equal(el('alSaveBtn').disabled, true, 'Save stays disabled while the first save waits');
        _record = async () => ({ workingCount: 2 });   // a second write, if one happens, lands at once
        await save();
        assert.equal(_writes.length, 1, 'the second tap must not write the range again');
        release({ workingCount: 2 });
        await first;
        assert.equal(el('alSaveBtn').textContent, 'Record Annual Leave', 'and it recovers when the save lands');
    });

    test('a save the range makes pointless puts the label back and keeps the range', async () => {
        // Every day in the range is a rest day: `workingCount` comes back 0, the write is a no-op,
        // and the range is deliberately KEPT so the admin can adjust it rather than re-enter it.
        const { section } = wire();
        _restDays = new Set(['2026-10-05', '2026-10-06']);
        setRange(section, '2026-10-05', '2026-10-06');
        // The preview disables Save when there are no working days; the handler is still the thing
        // under test, so fire it directly.
        _record = async () => ({ workingCount: 0 });
        await save();
        assert.equal(el('alSaveBtn').textContent, 'Record Annual Leave');
        assert.equal(_pickerResets, 0, 'a no-op save must not clear the range');
    });

    // 4 Dec 2026: "Save anyway" hands focus back to this Record button (admin-confirm-bar.js), and a
    // save that clears the range then disables it — leaving the keyboard on a disabled control, as a press of
    // Record from the keyboard always had. The week grid's rule: the line saying what happened takes it.
    describe('the keyboard is handed on when the save disables the button it was on', () => {
        /** Focus as the page holds it, on the fake document. @param {any} node */
        const focusOn = (node) => { /** @type {any} */ (fakeDocument).activeElement = node; };
        afterEach(() => { delete (/** @type {any} */ (fakeDocument)).activeElement; });
        /** Give the feedback line the platform's `focus()`. */
        const focusable = () => { el('alFeedback').focus = () => focusOn(el('alFeedback')); };

        test('a save from Record, focused, ends with focus on the receipt', async () => {
            const { section } = wire();
            setRange(section, '2026-10-05', '2026-10-06');
            focusable();
            focusOn(el('alSaveBtn'));
            await save();
            assert.equal(el('alSaveBtn').disabled, true, 'premise: the range cleared, so Record is disabled');
            assert.match(el('alFeedback').textContent, /Recorded/);
            assert.equal(/** @type {any} */ (fakeDocument).activeElement, el('alFeedback'),
                'focus was left on the disabled Record button');
        });

        test('a press that did not hold focus moves nobody, and a Record still live keeps it', async () => {
            const { section } = wire();
            setRange(section, '2026-10-05', '2026-10-06');
            focusable();
            const elsewhere = { id: 'elsewhere' };
            focusOn(elsewhere);
            await save();
            assert.equal(/** @type {any} */ (fakeDocument).activeElement, elsewhere, 'a tap from elsewhere was pulled away');

            setRange(section, '2026-10-05', '2026-10-06');
            _record = async () => { throw new Error('nope'); };
            focusOn(el('alSaveBtn'));
            await save();
            assert.equal(el('alSaveBtn').disabled, false, 'premise: a failed save leaves Record live');
            assert.equal(/** @type {any} */ (fakeDocument).activeElement, el('alSaveBtn'), 'a live Record keeps the keyboard');
        });
    });
});

// C. WHAT THE ADMIN IS TOLD

describe('what the admin is told', () => {
    /** Run a save whose write rejects with `err`, and return the feedback element. */
    async function failWith(/** @type {any} */ err) {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        _record = async () => { throw err; };
        await save();
        return el('alFeedback');
    }

    test('a PARTIAL commit must not say the write did not happen', async () => {
        // The one that matters most. Earlier chunks of a long range committed; the connection then
        // dropped. Told "couldn't save", an admin retries and double-books. The message must leave
        // the admin checking rather than repeating.
        const fb = await failWith(Object.assign(new Error('boom'), { partialCommit: true }));
        assert.match(fb.textContent, /may already be saved/i);
        assert.doesNotMatch(fb.textContent, /couldn['’]t save/i);
        assert.equal(fb.className, 'feedback error');
    });

    // A COLLEAGUE'S CHANGE, NOT THE CONNECTION (v25.90). Each part of a long range is checked against the
    // server; a later part refused because somebody changed one of its days, after earlier parts landed,
    // is said as exactly that — "the connection dropped" would send the admin looking at their signal.
    test('a later part REFUSED over a colleague\'s change says so — some days saved, nothing about the connection', async () => {
        const fb = await failWith(Object.assign(new Error('changed'), { partialCommit: true, code: 'overrides/delete-refused', line: 'x' }));
        assert.match(fb.textContent, /Someone else has changed a day in this range/);
        assert.match(fb.textContent, /some days are saved/);
        assert.doesNotMatch(fb.textContent, /connection/i);
        assert.equal(fb.className, 'feedback error');
    });

    test('a FIRST part refused writes nothing, and its own line — naming the day — is what is shown', async () => {
        const { asksReload } = await import('../status-text.js');   // as `refusedLine` says it (admin-overrides.js, mocked here)
        const line = asksReload('Someone else has changed Mon 5 Oct since the page loaded, so nothing was saved. Reload the page to see the latest, then try again.');
        const fb = await failWith(Object.assign(new Error(line), { code: 'overrides/delete-refused', line }));
        assert.equal(fb.textContent, `⚠ ${line}Reload the page`, 'the advice, then the button that does it');
    });

    test('a booking refused before it wrote (records unread, nobody signed in) shows that refusal’s own words', async () => {
        // `writeBlock`'s (admin-overrides.test.mjs drives the real ones): never "check your connection".
        const fb = await failWith(Object.assign(new Error('cache/load-failed'), { line: 'Couldn’t load this person’s saved changes — open Saved Changes and select Try again.' }));
        assert.equal(fb.textContent, "⚠ Couldn’t load this person’s saved changes — open Saved Changes and select Try again.");
    });

    // A WRITE OF UNKNOWN OUTCOME IS SAID OF THE BOOKING (audit, 18 Dec 2026). The line was worked out for "this booking"
    // and then thrown away for the shared one, which says "this change"; and a part landed before an earlier write
    // on the page was found unconfirmed read as a sign-out.
    test('signed out mid-booking: "this booking", or "the rest of this booking" once a part landed', async () => {
        const { SIGNED_OUT_CODE, UNCONFIRMED_CODE, UNCONFIRMED_LINE } = await import('../write-gate.js');
        assert.equal((await failWith(Object.assign(new Error('out'), { code: SIGNED_OUT_CODE }))).textContent,
            '⚠ You were signed out before this booking was confirmed. Sign in again, then check Saved Changes.');
        _els = {};
        assert.equal((await failWith(Object.assign(new Error('out'), { code: SIGNED_OUT_CODE, partialCommit: true }))).textContent,
            '⚠ You were signed out before the rest of this booking was confirmed. Sign in again, then check Saved Changes.');
        _els = {};
        assert.equal((await failWith(Object.assign(new Error('held'), { code: UNCONFIRMED_CODE, partialCommit: true }))).textContent,
            '⚠ ' + UNCONFIRMED_LINE + 'Reload the page', 'an earlier unconfirmed write is not a sign-out');
    });

    test('an unrecognised failure falls back to the connection message', async () => {
        const fb = await failWith(new Error('something nobody has seen'));
        assert.match(fb.textContent, /connection/i);
    });

    test('no working days is reported as a NON-event, never as a success', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        _record = async () => ({ workingCount: 0 });
        await save();
        const fb = el('alFeedback');
        assert.match(fb.textContent, /no working days/i);
        assert.equal(fb.className, 'feedback error');
        assert.doesNotMatch(fb.textContent, /recorded/i);
    });

    test('a success names the count and the member, and fires the toast', async () => {
        // The card resets and scrolls away, so the bottom toast is the confirmation that survives —
        // the inline feedback alone can end up off-screen.
        const { section, calls } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        const undo = { written: [{ date: '2026-10-05' }], before: () => null };
        _record = async () => /** @type {any} */ ({ workingCount: 3, undo });
        await save();

        const fb = el('alFeedback');
        assert.deepEqual([calls.undo.length, calls.undo[0]], [1, undo], 'Undo is handed the writer\'s own record of what its days held');
        assert.equal(fb.className, 'feedback success');
        assert.match(fb.textContent, /3/);
        assert.match(fb.textContent, new RegExp(MEMBER.replace('.', '\\.')));
        assert.deepEqual(calls.atFoot, [['alFeedback', fb.textContent]], 'the foot says it too, with its Undo');
        assert.equal(fb.getAttribute('aria-live'), 'off', 'and it is heard from there, once');
        assert.equal(calls.afterSave.length, 1, 'the AL banner and boxes must be refreshed');
        assert.deepEqual(calls.jump[0], [MEMBER, '2026-10-05'], 'Change a Shift jumps to what was recorded');
    });

    test('Change a Shift jumps to the first day WRITTEN, not to a rest day the range started on', async () => {
        _restDays = new Set(['2026-10-03', '2026-10-04']);
        for (const cfg of [{}, { project: () => ({ writing: ['2026-10-05', '2026-10-06'] }) }]) {   // Absent's card, then leave's
            _els = {};
            const { section, calls } = wire({ cfg });
            setRange(section, '2026-10-03', '2026-10-06');
            await save();
            assert.deepEqual(calls.jump[0], [MEMBER, '2026-10-05'], 'the week before, holding nothing just recorded');
        }
    });

    test('a failure RETAINS the range — there is nothing to re-enter', async () => {
        // Also named by the review. Only a SUCCESS clears the picker; a failed save must leave the
        // dates exactly as chosen, because the admin's next act is to retry or adjust, and a
        // 60-day AL range re-entered by hand is how a retry becomes a different booking.
        for (const err of [new Error('generic'), Object.assign(new Error('refused'), { line: 'Refused.' })]) {
            _els = {}; _pickerResets = 0;
            const { section } = wire();
            setRange(section, '2026-10-05', '2026-10-09');
            _record = async () => { throw err; };
            await save();
            assert.equal(_pickerResets, 0, `${err.message}: the range must be kept`);
            assert.equal(el('alFrom').value, '2026-10-05');
            assert.equal(el('alSaveBtn').disabled, false, `${err.message}: still retryable`);
        }
    });

    test('a receipt that cannot be built is a failure that is SAID, and does not leave every Save on the page locked', async () => {
        const { section } = wire({ cfg: { skippedDays: () => { throw new Error('x'); } } });
        setRange(section, '2026-10-05', '2026-10-06');
        await save();
        assert.equal(el('alFeedback').className, 'feedback error');
        assert.deepEqual([_writes.length, _lockCalls.at(-1), el('alSaveBtn').disabled], [0, false, false]);
    });

    test('a FAILED save refreshes nothing and jumps nowhere', async () => {
        // Without this the success case above cannot distinguish "ran the success path" from "ran
        // both paths".
        const { section, calls } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        _record = async () => { throw new Error('nope'); };
        await save();
        assert.equal(calls.afterSave.length, 0);
        assert.equal(calls.jump.length, 0);
        assert.equal(calls.atFoot.length, 0);
        assert.equal(el('alFeedback').getAttribute('aria-live'), 'polite', 'a refusal is only on the card, so it is heard there');
    });
});

// D. NO REST-DAY QUESTION: THE PROJECTION ALONE DECIDES THE BUTTON (owner, 30 Nov 2026)
// The range card asked "was it a swapped working day?" from v23.75 and refused to save unanswered. The
// owner retired it: "The multi-day annual leave pickers should continue to skip rest days." So the factory
// draws no question, and whether Save has anything to record is the projection's.

describe('D. the range asks no rest-day question', () => {
    const REST = '2026-10-09';
    test('Save stays off when every day resolves to nothing written (review A2)', () => {
        // A rest day holding an absence passes `isWorkingDate` (its value is not a rest value), so the old
        // "any working day?" test armed Save for a range the projection writes nothing on.
        /** @type {string[]} */ let writing = [];
        const { section } = wire({ cfg: { project: () => ({ writing }) } });
        setRange(section, REST, REST);
        assert.equal(el('alSaveBtn').disabled, true, 'nothing written: nothing to record');
        writing = [REST];
        section.updatePreview();
        assert.equal(el('alSaveBtn').disabled, false, 'one day written: one to record');
    });
});

// E. THE RECEIPT NAMES WHAT IT LEFT ALONE, AND WHO IT WAS FOR (polish round 2)
// .claude/rules/admin.md → "AL on a rest day": the range SKIPS every rest day (owner, 30 Nov 2026) and the
// save receipt NAMES the days it left alone. Before v23.88 this card said only "Recorded N days", so a skipped
// rest day vanished from the one line the manager reads after pressing Save. These run the REAL projection,
// wired as `admin-al.js` wires it (`skipRestDays`), through the real listener.

const { projectAlBooking } = await import('../admin-al-projection.js');
const { getBaseShift } = await import('../roster-data.js');
const { parseISODate } = await import('../date-format.js');
const { isRestShift } = await import('../override-utils.js');

describe('the receipt names the rest days it left alone', () => {
    const MEMBER_OBJ = /** @type {any} */ (teamMembers.find(m => m.name === MEMBER));
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    /** A working weekday followed by a non-Sunday rest day, found from the roster, never written down. */
    const pair = (() => {
        for (let i = 0; i < 200; i++) {
            const a = new Date(2026, 9, 1 + i), b = new Date(2026, 9, 2 + i);
            if (a.getDay() === 0 || b.getDay() === 0) continue;
            if (isRestShift(getBaseShift(MEMBER_OBJ, parseISODate(iso(a))))) continue;
            if (!isRestShift(getBaseShift(MEMBER_OBJ, parseISODate(iso(b))))) continue;
            return { work: iso(a), rest: iso(b) };
        }
        return null;
    })();

    const realAlCfg = { cfg: {
        project: (/** @type {any} */ { dates, memberObj, ovByDate }) =>
            projectAlBooking({ member: memberObj, dates, ovByDate, skipRestDays: true }),
    } };
    test('the roster offers the case (a working day followed by a rest day)', () => {
        assert.ok(pair, `no working day followed by a rest day for ${MEMBER} — the cases below prove nothing`);
    });

    test('a rest day is skipped unasked, NAMED in the receipt, and not written', async () => {
        // Teeth: replacing `_showSaved(…, lines)` with the old bare setStatus, or an empty `leftAlone`
        // from `_receipt`, fails here — the receipt is back to the count alone.
        const { work, rest } = /** @type {any} */ (pair);
        const { section } = wire(realAlCfg);
        setRange(section, work, rest);
        assert.equal(el('alSaveBtn').disabled, false, 'nothing to answer: the working day is recordable');
        await save();

        const fb = el('alFeedback');
        assert.equal(fb.className, 'feedback success');
        assert.match(fb.textContent, new RegExp(`${rest} — rest day — no leave needed, nothing to record`),
            "the skipped day must be named, in the week grid's own words");
        assert.doesNotMatch(fb.textContent, new RegExp(`${work} — rest day`), 'the recorded day is not a rest day');
        assert.equal(fb.getAttribute('aria-live'), 'polite', 'the foot names no days, so a screen reader hears them here');
    });

    // Audit, 24 Dec 2026: a range replaced an absence, a training day or booked leave with no word, before or after.
    test('a record the booking REPLACES is named in the receipt; the shift an upload put there is not', async () => {
        const { work, rest } = /** @type {any} */ (pair);
        const record = async (/** @type {any} */ ov) => {
            _ovMap = new Map([[work, { id: 'old1', date: work, ...ov }]]);
            const { section } = wire(realAlCfg);
            setRange(section, work, rest);
            await save();
            return el('alFeedback').textContent;
        };
        assert.match(await record({ type: 'sick', value: 'SICK', source: 'manual' }), /Absent replaced on /);
        assert.doesNotMatch(await record({ type: 'shift', value: '09:00-17:00', source: 'roster_import' }), /replaced/);
        // A Spare day is a turn like any other: an upload's is the day being taken off, one set by hand is named.
        assert.doesNotMatch(await record({ type: 'spare_shift', value: 'SPARE', source: 'roster_import' }), /replaced/);
        assert.match(await record({ type: 'spare_shift', value: 'SPARE', source: 'manual' }), /Changed shift replaced on /);
    });

    test('a rest day that ALREADY held leave is named as kept, not as clear (v23.93 wording)', async () => {
        // The Calendar will go on showing leave there; "no leave needed" would contradict it.
        const { work, rest } = /** @type {any} */ (pair);
        _ovMap = new Map([[rest, { id: 'old1', date: rest, type: 'annual_leave', value: 'AL' }]]);
        const { section } = wire(realAlCfg);
        setRange(section, work, rest);
        await save();
        const text = el('alFeedback').textContent;
        assert.match(text, new RegExp(`${rest} — rest day — the leave already recorded here stays`));
        assert.doesNotMatch(text, /no leave needed/);
        // The range has no control for one day, so the receipt points to where the day CAN be changed.
        assert.match(text, /to remove it, select AL on that day in Change a Shift/);
        assert.doesNotMatch(text, /select AL on this day again/, 'the leave card has no AL control for one day');
    });

    test('the allowance check is handed the booking alone — no answers to project', async () => {
        // The check projects this save as the preview does (admin-al.js); with no question there are no answers.
        const { work, rest } = /** @type {any} */ (pair);
        const { section, calls } = wire(realAlCfg);
        setRange(section, work, rest);
        await save();
        assert.equal(calls.checked.length, 1, 'premise: the check ran once');
        assert.deepEqual(calls.checked[0].projection.writing, [work], 'on the projection the preview drew');
    });

    test('a range with no rest day adds no receipt lines', async () => {
        const { work } = /** @type {any} */ (pair);
        const { section } = wire(realAlCfg);
        setRange(section, work, work);
        await save();
        assert.doesNotMatch(el('alFeedback').textContent, /rest day/);
    });
});

describe("the receipt keeps the member's name on one line", () => {
    test('the name is its own nowrap span, and the sentence reads back whole', async () => {
        // Teeth: `setStatus(feedbackEl, text)` alone (the old line) leaves no `.feedback-name` child.
        // "Recorded 4 days of Annual Leave for R. / Forrester-Blackstock" broke at 390px.
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        _record = async () => ({ workingCount: 2 });
        await save();
        const fb = el('alFeedback');
        assert.equal(fb.textContent, `✓ Recorded 2 days for ${MEMBER}`, 'the sentence is unchanged');
        const name = fb._kids.find((/** @type {any} */ k) => k.className === 'feedback-name');
        assert.ok(name, 'the member name must be wrapped so CSS can keep it on one line');
        assert.equal(name.textContent, MEMBER);
    });
});

// THE WHOLE-APP CHECK (10 Nov 2026). Each case below fails on the code before the fix.

const iso10 = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Whether `m` works `date` on the base roster — a named shift, not a Spare day: since 21 Nov 2026 a
 *  Spare week costs at most four days, so a run through one would test that cap, not these cards.
 *  @param {any} m @param {string} date */
const works = (m, date) => { const base = getBaseShift(m, parseISODate(date)); return !isRestShift(base) && base !== 'SPARE'; };

// F. ONE PICTURE OF THE MEMBER: a save decides nothing from records that have not been read. The
// preview, the allowance check, the answers and the receipt were all decided from the cache as it
// stood at the click while the write waited for the read and decided again — so the click refuses,
// as the week grid's does, in its words.
describe('F. a save on a member whose records have not been read is refused, not half-decided', () => {
    test('still loading: nothing is checked, nothing is written, and it says so', async () => {
        const { section, calls } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        _authority = false;
        await save();
        assert.equal(_writes.length, 0, 'the write must not run on two pictures of the member');
        assert.equal(calls.checked.length, 0, 'the allowance check must not run on records that have not arrived');
        assert.match(el('alFeedback').textContent, /Still loading this person’s saved changes — try again in a moment/);
        assert.equal(el('alFeedback').className, 'feedback error');
    });

    test('a read that failed says where to retry it, not to wait', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        _authority = false; _loadFailed = true;
        await save();
        assert.equal(_writes.length, 0);
        assert.match(el('alFeedback').textContent, /Couldn’t load this person’s saved changes — open Saved Changes and select Try again\./);
    });

    test('with no signal it says that, before Save and at it — not that a read is on its way', async () => {
        const { section } = wire();
        _authority = false; _loadFailed = 'offline';   // as the store says of a read no server answered
        setRange(section, '2026-10-05', '2026-10-07');
        const line = "You’re offline, so this person’s saved changes can’t be checked — reconnect, then try again.";
        assert.equal(el('alPreview').textContent, line);
        await save();
        assert.equal(el('alFeedback').textContent, `⚠ ${line}`);
        assert.equal(_writes.length, 0);
    });

    test('once the read has landed, the same press books', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        _authority = false;
        await save();
        _authority = true;
        await save();
        assert.equal(_writes.length, 1);
    });

    // …AND THE PREVIEW STATES NO FIGURES FROM THEM (admin-override-coverage.js): unread records are an empty slice,
    // so a drawn preview counted no leave and asked nothing. It shows the empty state instead, until they land.
    test('the preview draws no figures while the records are unread, and draws them once they land', () => {
        /** @type {any[]} */ const drawn = [];
        const { section } = wire({ cfg: { renderReady: (/** @type {any} */ ctx) => { drawn.push(ctx); return '<p>ready</p>'; } } });
        _authority = false;
        setRange(section, '2026-10-05', '2026-10-07');
        assert.equal(drawn.length, 0, 'nothing is drawn from records that have not been read');
        assert.equal(el('alPreview').className, 'al-preview empty');
        assert.equal(el('alPreview').textContent, "Loading this person’s saved changes…", 'it redraws itself, so it asks nothing of the reader');
        assert.equal(el('alSaveBtn').disabled, true);
        _loadFailed = true;
        section.updatePreview();
        assert.match(el('alPreview').textContent, /Couldn’t load this person’s saved changes — open Saved Changes and select Try again\./);
        _authority = true; _loadFailed = false;
        section.updatePreview();
        assert.equal(drawn.length, 1);
        assert.equal(el('alPreview').className, 'al-preview ready');
    });
});

// G. THE CLICK ACTS ON THE RECORD AS IT STANDS NOW. A period deleted from the list under a drawn preview
// turns a rest day that counted (its leave recorded over a swapped-in shift) into a plain rest day. Until
// 30 Nov 2026 the click asked about it; the card asks nothing now, so the click's own plan SKIPS it and the
// receipt names it — the preview's stale count may not book it.
describe('G. a rest day the record no longer settles is skipped at the click, and named', () => {
    const MEMBER_OBJ = /** @type {any} */ (teamMembers.find(m => m.name === MEMBER));
    const pair = (() => {
        for (let i = 0; i < 200; i++) {
            const a = new Date(2026, 9, 1 + i), b = new Date(2026, 9, 2 + i);
            if (a.getDay() === 0 || b.getDay() === 0) continue;
            if (works(MEMBER_OBJ, iso10(a)) && !works(MEMBER_OBJ, iso10(b))) return { work: iso10(a), rest: iso10(b) };
        }
        return null;
    })();
    const realAlCfg = { cfg: {
        project: (/** @type {any} */ { dates, memberObj, ovByDate }) =>
            projectAlBooking({ member: memberObj, dates, ovByDate, skipRestDays: true }),
    } };

    test('the record under the drawn preview goes, and the save skips the day and names it', async () => {
        assert.ok(pair, 'premise: a working day followed by a rest day');
        const { work, rest } = /** @type {any} */ (pair);
        // The rest day holds leave over a swapped-in shift, so it counts and the preview writes it.
        _ovMap = new Map([[rest, { id: 'old', date: rest, type: 'annual_leave', value: 'AL', replacedType: 'shift' }]]);
        /** What the card last planned. @type {any} */ let planned = null;
        const { section } = wire({ cfg: { project: (/** @type {any} */ o) => (planned = realAlCfg.cfg.project(o)) } });
        setRange(section, work, rest);
        assert.ok(planned.writing.includes(rest), 'premise: the rest day is written');
        _ovMap = new Map();          // the period is deleted from the list below; the preview is not redrawn
        _record = async () => ({ workingCount: 1 });
        await save();
        assert.equal(_writes.length, 1, 'the working day books');
        assert.match(el('alFeedback').textContent, new RegExp(`${rest} — rest day — no leave needed, nothing to record`),
            'the day the click skipped is named — never left out without a word');
    });
});

// H. A WORKED SUNDAY IS SET AS A REST DAY, AND THE CARDS SAY SO. The writer puts a `correction`/RD on
// every worked Sunday in a leave or absence range (admin.md); the preview called it "rest day skipped"
// and the receipt said nothing, so a "Set as Rest Day" row nobody asked for appeared in Saved Changes.
// The REAL cards, wired as the page wires them.
const { initALSection } = await import('../admin-al.js');
const { initSickSection } = await import('../admin-sick.js');
describe('H. the Sunday a range sets as a rest day is named in the preview and the receipt', () => {
    beforeEach(() => { _realWorkingDate = true; });   // the cards' own rest-day count, Sundays included
    /** A Saturday and Monday worked either side of a worked Sunday, found from the roster. */
    const weekend = (() => {
        for (const m of LINE) {
            for (let i = 0; i < 365; i++) {
                const sun = new Date(2026, 9, 4 + i);
                if (sun.getDay() !== 0) continue;
                const sat = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() - 1);
                const mon = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + 1);
                if ([sat, sun, mon].every(d => works(m, iso10(d)))) return { m, dates: [sat, sun, mon].map(iso10) };
            }
        }
        return null;
    })();
    /** The page's own deps for both cards, inert where a test does not read them. */
    const deps = (/** @type {string} */ name) => ({
        alMember: memberSelect(name), sickMember: memberSelect(name),
        syncMemberDisplay() {}, syncSickMemberDisplay() {}, populateMemberDropdown() {},
        updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {},
        getCurrentUser: () => 'A. Admin', showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {},
    });
    const open = (/** @type {string} */ prefix, /** @type {string} */ from, /** @type {string} */ to) => {
        el(prefix + 'From').value = from; el(prefix + 'To').value = to;
        for (const fn of el(prefix + 'To')._on.change ?? []) fn();
    };

    test('premise: some member works a Saturday, the Sunday after it and the Monday', () => {
        assert.ok(weekend, 'no worked Sunday between two worked days on the roster — the cases below prove nothing');
    });

    test('Annual Leave: the preview names it, and does not count it as a rest day skipped', () => {
        const { m, dates } = /** @type {any} */ (weekend);
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ (deps(m.name)));
        open('al', dates[0], dates[2]);
        assert.match(el('alPreview').innerHTML, /1 rostered Sunday set as a rest day \(Sundays aren’t contracted\)/);
        assert.doesNotMatch(el('alPreview').innerHTML, /rest days? (skipped|not counted)/);
    });

    test('Absence: the same', () => {
        const { m, dates } = /** @type {any} */ (weekend);
        for (const id of ['sickFrom', 'sickTo', 'sickPreview', 'sickSaveBtn', 'sickFeedback']) el(id);
        initSickSection(/** @type {any} */ (deps(m.name)));
        open('sick', dates[0], dates[2]);
        assert.match(el('sickPreview').innerHTML, /1 rostered Sunday set as a rest day \(Sundays aren’t contracted\)/);
        assert.doesNotMatch(el('sickPreview').innerHTML, /rest days? (skipped|not counted)/);
    });

    test('the receipt names the Sunday the writer set — and only when the writer says it did', async () => {
        const { m, dates } = /** @type {any} */ (weekend);
        const run = async (/** @type {number} */ sundayCount) => {
            _els = {}; _writes = [];
            _record = async () => ({ workingCount: 2, sundayCount });
            const { section } = wire({ member: m.name });
            setRange(section, dates[0], dates[2]);
            await save();
            return el('alFeedback').textContent;
        };
        assert.match(await run(1), new RegExp(`${dates[1]} — Sunday, set as a rest day`));
        assert.doesNotMatch(await run(0), /Sunday/, 'a correction the writer did not make is not reported');
    });
});

// I. ONE FADE PER FEEDBACK LINE. The success fade was the card's own timer, and the line is shared
// with the list below that reports its deletes; a later message could be taken down by an earlier
// message's fade — including an error, or a receipt that is meant never to time out.
describe('I. a message on the feedback line is never taken down by an earlier one\'s fade', () => {
    test('premise: a plain success fades after seven seconds', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        await save();
        assert.equal(el('alFeedback').className, 'feedback success');
        mock.timers.tick(7000);
        assert.equal(el('alFeedback').className, 'feedback');
    });

    test('a refusal three seconds after a success is still up when the success\'s fade comes due', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        await save();                                     // t=0: success, its fade due at 7s
        mock.timers.tick(3000);
        setRange(section, '2026-10-05', '2026-10-06');
        _otherSaveInFlight = true;
        await save();                                     // t=3s: refused — another save is sending
        mock.timers.tick(4500);                           // t=7.5s
        assert.equal(el('alFeedback').className, 'feedback error');
        assert.match(el('alFeedback').textContent, /Another change is still saving/);
    });

    test('a fade started elsewhere on the same line does not hide a receipt that names days', async () => {
        const { fadeFeedback } = await import('../feedback-line.js');
        const { section } = wire({ cfg: { project: () => ({ writing: ['2026-10-05'], answeredFree: ['2026-10-06'] }) } });
        fadeFeedback(el('alFeedback'), 'feedback', 6000);    // the list below reported a delete
        setRange(section, '2026-10-05', '2026-10-06');
        await save();                                         // a receipt with a named day: no fade
        mock.timers.tick(10_000);
        assert.equal(el('alFeedback').className, 'feedback success');
    });
});

// J. A REFUSED WRITE IS A SIGN-IN PROBLEM, NOT THE CONNECTION — the week grid's own wording.
describe('J. a refused write is worded as the week grid words it', () => {
    test('permission-denied', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        _record = async () => { throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }); };
        await save();
        assert.match(el('alFeedback').textContent, /Couldn’t save — you may have been signed out\. Please sign in again\./);
        assert.doesNotMatch(el('alFeedback').textContent, /connection/);
    });
});

// K. WHAT THE CARD HANDS ON AFTER A SAVE: the days written, so the recorded list can let go of a year chosen before the
// booking that would hide them (Admin audit, 27 Dec 2026). (The picker keeps its month: admin-rangepicker.test.mjs.)
describe('K. a save hands on the days it wrote', () => {
    test('the days written, never the days picked', async () => {
        /** @type {any[]} */ const handed = [];
        const { section } = wire({ cfg: { afterSave: (/** @type {string[]} */ days) => { handed.push(days); } } });
        _restDays = new Set(['2026-10-06']);
        setRange(section, '2026-10-05', '2026-10-07');
        await save();
        assert.deepEqual(handed, [['2026-10-05', '2026-10-07']]);
        assert.equal(_pickerResets, 1, 'and the range is cleared');
    });
});

// L. A DAY THAT ALREADY HOLDS LEAVE IS NOT A NEW DAY (review, Nov 2026). With three of five days
// already leave, the preview said "5 days of Annual Leave" and the receipt "Recorded 5 days", while the
// balance fell by 2. The REAL card and projection (`alreadyBooked`); the writer is the mock.
describe('L. days that already hold leave are counted apart from the new ones', () => {
    beforeEach(() => { _realWorkingDate = true; });
    /** A member and five days in a row that they work, none a Sunday — found from the roster. */
    const run = (() => {
        for (const m of LINE) {
            /** @type {string[]} */ const days = [];
            for (let i = 0; i < 25 && days.length < 5; i++) {
                const d = new Date(2027, 2, 1 + i);   // March 2027, before Easter: no bank holiday in reach
                if (d.getDay() === 0 || !works(m, iso10(d))) { days.length = 0; continue; }
                days.push(iso10(d));
            }
            if (days.length === 5) return { m, days };
        }
        return null;
    })();
    /** @type {string[]} */ let toasts = [];
    const deps = (/** @type {string} */ name) => ({
        alMember: memberSelect(name), syncMemberDisplay() {}, populateMemberDropdown() {},
        updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {},
        getCurrentUser: () => 'A. Admin', showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {},
        offerUndo: (/** @type {string} */ _line, /** @type {any} */ _landed, /** @type {string} */ said) => { toasts.push(said); },
    });
    /** The card wired for `m`, the first three days already annual leave, the five on screen. */
    const book = (/** @type {any} */ m, /** @type {string[]} */ days) => {
        toasts = [];
        _ovMap = new Map(days.slice(0, 3).map(date => [date, { id: `h${date}`, memberName: m.name, date, type: 'annual_leave',
            value: 'AL', source: 'manual', createdAt: { seconds: 1_790_000_000 } }]));
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ (deps(m.name)));
        el('alFrom').value = days[0]; el('alTo').value = days[4];
        for (const fn of el('alTo')._on.change ?? []) fn();
    };

    test('premise: some member works five days in a row, none a Sunday', () => {
        assert.ok(run, 'no such run on the roster — the cases below prove nothing');
    });

    test('the preview counts the two new days, and names the three already booked', () => {
        const { m, days } = /** @type {any} */ (run);
        book(m, days);
        assert.match(el('alPreview').innerHTML, /<strong>2 new days<\/strong> of Annual Leave/);
        assert.match(el('alPreview').innerHTML, /\. <span class="preview-also">Also: 3 already booked/);
        assert.doesNotMatch(el('alPreview').innerHTML, /<strong>5 days<\/strong>/);
    });

    test('the receipt and the toast say the same, when the writer wrote the days the preview counted', async () => {
        const { m, days } = /** @type {any} */ (run);
        book(m, days);
        _record = async () => ({ workingCount: 5, sundayCount: 0 });
        await save();
        assert.equal(el('alFeedback').textContent, `✓ Recorded 2 new days of Annual Leave for ${m.name} (3 already booked)`);
        assert.deepEqual(toasts, [`✓ Recorded 2 new days of Annual Leave for ${m.name} (3 already booked)`]);
    });

    test('a writer that wrote other days than the plan is reported by its own count alone', async () => {
        const { m, days } = /** @type {any} */ (run);
        book(m, days);
        _record = async () => ({ workingCount: 4, sundayCount: 0 });
        await save();
        assert.equal(el('alFeedback').textContent, `✓ Recorded 4 days of Annual Leave for ${m.name}`);
    });
});

// M. THE ABSENCE PREVIEW NAMES THE DAYS IT LEAVES AS THE AL CARD DOES (review, Nov 2026). It called a day
// before the member's start date, and Christmas Day and Boxing Day, "rest days skipped": the first had not
// started, and for a member due at work the second pair is leave on the Calendar. The REAL card.
describe('M. the Absence card names a day before the start date and the Christmas days as themselves', () => {
    beforeEach(() => { _realWorkingDate = true; });
    const deps = (/** @type {string} */ name) => ({
        sickMember: memberSelect(name), syncSickMemberDisplay() {}, populateMemberDropdown() {},
        updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, getCurrentUser: () => 'A. Admin',
        showInChangeAShift() {}, showALConfirm() {}, hideALConfirm() {},
    });
    /** The Absence card for `name` with `from`–`to` on screen; its preview. */
    const preview = (/** @type {string} */ name, /** @type {string} */ from, /** @type {string} */ to) => {
        for (const id of ['sickFrom', 'sickTo', 'sickPreview', 'sickSaveBtn', 'sickFeedback']) el(id);
        initSickSection(/** @type {any} */ (deps(name)));
        el('sickFrom').value = from; el('sickTo').value = to;
        for (const fn of el('sickTo')._on.change ?? []) fn();
        return el('sickPreview').innerHTML;
    };
    const joiner = JOINER;

    test('Christmas Day and Boxing Day are named, never counted as rest days', () => {
        const html = preview(MEMBER, '2026-12-25', '2026-12-26');
        assert.match(html, /Also: Christmas Day and Boxing Day skipped/);
        assert.doesNotMatch(html, /rest day/);
    });

    test('a week of absence counts its working days, says how many rest days it skips, and names both ends of the range', () => {
        const days = Array.from({ length: 6 }, (_, i) => iso10(new Date(2026, 9, 12 + i)));   // Mon 12 to Sat 17 October
        const who = /** @type {any} */ (LINE.find(m => days.filter(d => !works(m, d)).length > 1));
        const off = days.filter(d => !works(who, d)).length;
        const html = preview(who.name, days[0], days[5]);
        assert.match(html, new RegExp(`<strong>${6 - off} absence days</strong>`));
        assert.match(html, new RegExp(`Also: ${off} rest days skipped`));
        assert.match(html.replace(/<[^>]*>/g, ''), new RegExp(`${days[0]} – ${days[5]}`));
    });

    test('days before the start date are named as that, never as rest days', () => {
        assert.ok(joiner, 'premise: a member on the roster has a start date');
        const s = /** @type {Date} */ (/** @type {any} */ (joiner).startDate);
        const before = (/** @type {number} */ n) => iso10(new Date(s.getFullYear(), s.getMonth(), s.getDate() - n));
        const html = preview(/** @type {any} */ (joiner).name, before(3), before(1));
        assert.match(html, /Also: 3 days skipped before their start date/);
        assert.doesNotMatch(html, /rest day/);
    });

    // THE LEAVE CARD'S OWN SENTENCE (test audit, 22 Dec 2026). Only the Absence card's was read: with the Leave card's
    // line taken out, a range across a start date said nothing of the days it left, and every test here stayed green.
    test('the Leave card says so too: a range across the start date names the days before it, and counts none of them', () => {
        assert.ok(joiner, 'premise: a member on the roster has a start date');
        const s = /** @type {Date} */ (/** @type {any} */ (joiner).startDate);
        const off = (/** @type {number} */ n) => iso10(new Date(s.getFullYear(), s.getMonth(), s.getDate() + n));
        _allOv = []; _ovMap = new Map();
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(/** @type {any} */ (joiner).name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = off(-2); el('alTo').value = off(6);
        for (const fn of el('alTo')._on.change ?? []) fn();
        const html = el('alPreview').innerHTML;
        assert.match(html, /of Annual Leave/, 'premise: the range holds days the card will write');
        assert.match(html, /2 days skipped before their start date/);
    });
});

// N. "SAVE ANYWAY" ANSWERS ONE PRESS, NEVER THE NEXT (review, Nov 2026). The bar's button sets the card's flag and
// presses Save, and the click takes the flag at its very top. But a Save the page has disabled since the bar went
// up ignores a programmatic click (the fake's `click()` does what the platform does), so the flag stayed set, and
// the next ORDINARY Save went past the allowance question unasked — a booking over the allowance, never asked about.
// The REAL cards and the real allowance rules; the writer is the mock. The member is INVENTED (below).
const { entitlementFor } = await import('../al-entitlement.js');
const { getPatternShift } = await import('../roster-data.js');
const { isBankHoliday } = await import('../special-days.js');
/** An invented main-line CEA, on the first week of the line that `fits` — never a colleague, because a failing
 *  assertion prints the receipt, and the receipt names the member beside their leave or absence.
 *  @param {(m: any) => boolean} [fits] */
const inventedCea = (fits = () => true) => {
    for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS; w++) {
        const m = { name: 'Q. Example', currentWeek: w, rosterType: 'main', role: 'CEA' };
        if (fits(m)) return m;
    }
    throw new Error('no week of the main line fits the case');
};
/** `m` on the REAL roster for each test of the block and off it after (as operations-roster-upload.test.mjs puts its
 *  starter on), so the cards' own lookup by name runs for real — the harness's point above. @param {any} m */
const onRosterForEachTest = (m) => {
    beforeEach(() => { teamMembers.push(m); });
    afterEach(() => { teamMembers.splice(teamMembers.indexOf(m), 1); });
};
describe('N. "Save anyway" answers the press it is given, and no later one', () => {
    beforeEach(() => { _realWorkingDate = true; });
    // Due at work on Boxing Day 2026, so the Absence case below has a day in lieu to take back.
    const QX = inventedCea(m => !isRestShift(getPatternShift(m, new Date(2026, 11, 26))) && getPatternShift(m, new Date(2026, 11, 26)) !== 'SPARE');
    onRosterForEachTest(QX);
    /** Every working weekday of `m` from `from`, skipping bank holidays and `not`, until `n` are found. */
    const workdays = (/** @type {any} */ m, /** @type {Date} */ from, /** @type {number} */ n, /** @type {string[]} */ not = []) => {
        /** @type {string[]} */ const out = [];
        for (const d = new Date(from); out.length < n; d.setDate(d.getDate() + 1)) {
            const date = iso10(d);
            if (d.getDay() !== 0 && !isBankHoliday(d) && works(m, date) && !not.includes(date)) out.push(date);
        }
        return out;
    };
    const leave = (/** @type {any} */ m, /** @type {string} */ date, /** @type {any} */ extra = {}) => ({ id: `n-${date}`, memberName: m.name, date,
        type: 'annual_leave', value: 'AL', source: 'manual', createdAt: { seconds: 1_790_000_000 }, ...extra });

    test('Annual Leave: pressed while a changed record has disabled Save, it saves nothing — and the next Save asks again', async () => {
        const m = QX;
        // A working weekday followed by a non-Sunday rest day, in June 2027.
        let work = '', rest = '';
        for (const d = new Date(2027, 5, 1); !rest; d.setDate(d.getDate() + 1)) {
            const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
            if (d.getDay() !== 0 && next.getDay() !== 0 && !isBankHoliday(d) && works(m, iso10(d)) && !works(m, iso10(next))) { work = iso10(d); rest = iso10(next); }
        }
        const allowance = /** @type {number} */ (entitlementFor(m, 2027, []));
        // The year full: leave on every day the allowance has, the last of them leave over a swapped-in shift on `rest`.
        const swapped = leave(m, rest, { replacedType: 'shift' });
        _allOv = [...workdays(m, new Date(2027, 1, 1), allowance - 1, [work]).map(d => leave(m, d)), swapped];
        _ovMap = new Map([[rest, swapped]]);
        /** @type {any[]} */ const confirms = [];
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        const card = initALSection(/** @type {any} */ ({ alMember: memberSelect(m.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm: (/** @type {any} */ q) => { confirms.push(q); }, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = work; el('alTo').value = rest;
        for (const fn of el('alTo')._on.change ?? []) fn();
        await save();
        assert.equal(confirms.length, 1, 'premise: one day over, so Save stops at the bar');
        // The records change under the showing bar: the period holding the swap is deleted, and a colleague sets the
        // working day as a rest day. Drawn again, the range writes nothing, so Save is disabled while the bar is up.
        const setRest = { id: `n-${work}`, memberName: m.name, date: work, type: 'correction', value: 'RD', source: 'manual', createdAt: { seconds: 1_790_000_000 } };
        _allOv = [..._allOv.filter(o => o !== swapped), setRest]; _ovMap = new Map([[work, setRest]]);
        card?.updateAlPreview?.();
        assert.equal(el('alSaveBtn').disabled, true, 'premise: Save is disabled under the showing bar');
        confirms.at(-1).resume();
        assert.equal(_writes.length, 0, 'a disabled Save records nothing, "Save anyway" or not');
        // The records come back: the booking costs two days again, so it is still one over.
        _allOv = [..._allOv.filter(o => o !== setRest), swapped]; _ovMap = new Map([[rest, swapped]]);
        card?.updateAlPreview?.();
        assert.equal(el('alSaveBtn').disabled, false, 'premise: Save is live again');
        await save();
        assert.equal(_writes.length, 0, 'the next ordinary Save must not go past the allowance unasked');
        assert.equal(confirms.length, 2, 'it stops at the bar again');
        // CONTROL: pressed while Save is live, "Save anyway" saves past the bar — that press, once.
        confirms.at(-1).resume();
        await new Promise(r => setImmediate(r));
        assert.equal(_writes.length, 1);
    });

    // THE CARD HANDS THE CHECK EVERY OVERRIDE THE PAGE HOLDS (test audit, 24 Nov 2026). The allowance check compares the
    // leave before the save with the leave after it, and a year whose counted leave RISES is checked too — so the
    // "before" must be the page's real overrides. Handed none (`overrides: []`), every year with leave in it looked as if
    // the save had raised it, and a booking well inside 2027 stopped at a bar about 2026. Read from the source until now;
    // asked of the real card here.
    test('Annual Leave: a booking inside one year never raises the bar about another year that is already over', async () => {
        const m = QX;
        const allowance2026 = /** @type {number} */ (entitlementFor(m, 2026, []));
        // 2026 over its allowance already (a state the app can hold: leave recorded before a figure changed), 2027 empty.
        _allOv = workdays(m, new Date(2026, 1, 1), allowance2026 + 1).map(d => leave(m, d));
        _ovMap = new Map();
        const [day] = workdays(m, new Date(2027, 5, 1), 1);
        /** @type {any[]} */ const confirms = [];
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(m.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm: (/** @type {any} */ q) => { confirms.push(q); }, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = day; el('alTo').value = day;
        for (const fn of el('alTo')._on.change ?? []) fn();
        await save();
        assert.deepEqual(confirms, [], 'a bar about 2026 for a booking in 2027 — the check was not handed the page\'s overrides');
        assert.equal(_writes.length, 1, 'and the booking is saved');
        // CONTROL: the same booking in 2026, the year that is over, does stop at the bar.
        _writes.length = 0;
        const [late] = workdays(m, new Date(2026, 10, 2), 1, _allOv.map(o => o.date));
        el('alFrom').value = late; el('alTo').value = late;
        for (const fn of el('alTo')._on.change ?? []) fn();
        await save();
        assert.equal(confirms.length, 1, 'premise: a booking in the year that is over is asked about');
    });

    // ONE REFRESH AFTER A SAVE, FOR EVERY VIEW OF LEAVE AND ABSENCE (25 Nov 2026). Each card's afterSave was a
    // hand-typed list of the page's refreshers, and the AL card's left out the Absence card's preview, which
    // stayed drawn over the days just booked. Both cards now hand the page's one `refreshLeaveViews`.
    test('both cards redraw every view of leave and absence after a save, through the page\'s one refresh', async () => {
        const m = QX;
        _allOv = []; _ovMap = new Map();
        const [day] = workdays(m, new Date(2027, 5, 1), 1);
        let refreshed = 0;
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(m.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, refreshLeaveViews() { refreshed++; }, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = day; el('alTo').value = day;
        for (const fn of el('alTo')._on.change ?? []) fn();
        await save();
        assert.equal(_writes.length, 1, 'premise: the booking saved');
        assert.equal(refreshed, 1, 'the Annual Leave card\'s save redraws every view, the Absence preview included');

        _writes.length = 0; refreshed = 0;
        for (const id of ['sickFrom', 'sickTo', 'sickPreview', 'sickSaveBtn', 'sickFeedback']) el(id);
        initSickSection(/** @type {any} */ ({ sickMember: memberSelect(m.name), syncSickMemberDisplay() {}, populateMemberDropdown() {},
            updateSickBookedBox() {}, refreshLeaveViews() { refreshed++; }, getCurrentUser: () => 'A. Admin', showInChangeAShift() {},
            showALConfirm() {}, hideALConfirm() {} }));
        const [absent] = workdays(m, new Date(2027, 6, 1), 1);
        el('sickFrom').value = absent; el('sickTo').value = absent;
        for (const fn of el('sickTo')._on.change ?? []) fn();
        for (const fn of el('sickSaveBtn')._on.click ?? []) await fn({});
        assert.equal(_writes.length, 1, 'premise: the absence saved');
        assert.equal(refreshed, 1, 'the Absence card\'s save redraws every view too');
    });

    test('Absence: the same for the bar an absence raises when it takes back a day in lieu', async () => {
        const p = QX;
        const worked = { id: 'n-boxing', memberName: p.name, date: '2026-12-26', type: 'rdw', value: '06:00-14:00', source: 'manual', createdAt: { seconds: 1_798_000_000 } };
        // 2027 booked to the allowance the worked Boxing Day gives it: an absence over that work takes the day back.
        _allOv = [...workdays(p, new Date(2027, 1, 1), /** @type {number} */ (entitlementFor(p, 2027, [worked]))).map(d => leave(p, d)), worked];
        _ovMap = new Map([[worked.date, worked]]);
        /** @type {any[]} */ const confirms = [];
        for (const id of ['sickFrom', 'sickTo', 'sickPreview', 'sickSaveBtn', 'sickFeedback']) el(id);
        initSickSection(/** @type {any} */ ({ sickMember: memberSelect(p.name), syncSickMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, getCurrentUser: () => 'A. Admin', showInChangeAShift() {},
            showALConfirm: (/** @type {any} */ q) => { confirms.push(q); }, hideALConfirm() {} }));
        el('sickFrom').value = worked.date; el('sickTo').value = worked.date;
        for (const fn of el('sickTo')._on.change ?? []) fn();
        for (const fn of el('sickSaveBtn')._on.click ?? []) await fn({});
        assert.equal(confirms.length, 1, 'premise: the day in lieu going leaves 2027 one over, so Save stops at the bar');
        const saveAnyway = confirms[0].resume;
        // Disabled since the bar went up — however it came to be — "Save anyway" reaches nothing.
        el('sickSaveBtn').disabled = true;
        saveAnyway();
        el('sickSaveBtn').disabled = false;
        for (const fn of el('sickSaveBtn')._on.click ?? []) await fn({});
        assert.equal(_writes.length, 0, 'the next ordinary Save must not go past the allowance unasked');
        assert.equal(confirms.length, 2, 'it stops at the bar again');
        // CONTROL: pressed while Save is live, it records the absence.
        confirms[1].resume();
        await new Promise(r => setImmediate(r));
        assert.deepEqual(_writes.map(w => [w.type, w.dates]), [['sick', [worked.date]]]);
    });
});

// O. THE ABSENCE CARD LEAVES A REST DAY'S RDW OR LEAVE AS IT IS, AND SAYS SO (review, Nov 2026). The Calendar
// hides an absence on a rest day unless it replaced contracted work, so one written over a rest day's Rest Day
// Working replaced a record that showed with one that never does — while the preview and the receipt counted
// it as an absence day. The REAL card and projection; the writer is the mock. The member is invented, as in N.
const { fmtPeriodDate, formatDisplay: realFormatDisplay } = await import('../admin-period-dates.js');
describe('O. the Absence card names a rest day it leaves as it is, and records nothing on it', () => {
    beforeEach(() => { _realWorkingDate = true; });
    /** A working weekday followed by a non-Sunday rest day for `m`, in October 2026. @param {any} m */
    const pairOf = (m) => {
        for (let i = 1; i < 60; i++) {
            const a = new Date(2026, 9, i), b = new Date(2026, 9, i + 1);
            if (a.getDay() === 0 || b.getDay() === 0) continue;
            if (works(m, iso10(a)) && !works(m, iso10(b))) return { work: iso10(a), rest: iso10(b) };
        }
        return null;
    };
    const QX = inventedCea(m => pairOf(m) !== null);
    const found = { m: QX, ...pairOf(QX) };
    onRosterForEachTest(QX);
    /** The real card for `found.m`, with the rest day holding Rest Day Working (or `over`), and `from`–`to` on screen. */
    const card = (/** @type {string} */ from, /** @type {string} */ to, over = { type: 'rdw', value: '07:00-15:00' }) => {
        const { m, rest } = /** @type {any} */ (found);
        const rdw = { id: 'o-rdw', memberName: m.name, date: rest, source: 'manual', ...over };
        _ovMap = new Map([[rest, rdw]]); _allOv = [rdw];
        for (const id of ['sickFrom', 'sickTo', 'sickPreview', 'sickSaveBtn', 'sickFeedback']) el(id);
        initSickSection(/** @type {any} */ ({ sickMember: memberSelect(m.name), syncSickMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, getCurrentUser: () => 'A. Admin', showInChangeAShift() {},
            showALConfirm() {}, hideALConfirm() {} }));
        el('sickFrom').value = from; el('sickTo').value = to;
        for (const fn of el('sickTo')._on.change ?? []) fn();
        return el('sickPreview').innerHTML;
    };

    test('premise: a working day followed by a rest day on some line', () => { assert.ok(found.work && found.rest); });

    test('the preview counts the working day only, and names the rest day left as it is', () => {
        const { work, rest } = /** @type {any} */ (found);
        const html = card(work, rest);
        assert.match(html, /<strong>1 absence day<\/strong>/);
        assert.ok(html.includes(`${fmtPeriodDate(rest)} left as it is: Rest Day Working on a rest day, where an absence would not show`), html);
        assert.doesNotMatch(html, /rest days? (skipped|not counted)/, 'not a bare rest day: something is recorded there');
    });

    test('LEAVE on the rest day is called leave, in the preview and the receipt, with the pill that removes it', async () => {
        const { work, rest } = /** @type {any} */ (found);
        const html = card(work, rest, { type: 'annual_leave', value: 'AL' });
        assert.ok(html.includes(`${fmtPeriodDate(rest)} left as it is: leave on a rest day, where an absence would not show`), html);
        _record = async () => ({ workingCount: 1, sundayCount: 0 });
        for (const fn of el('sickSaveBtn')._on.click ?? []) await fn({});
        assert.match(el('sickFeedback').textContent, /rest day; the leave recorded here was left as it is.*\(to remove it, select AL on the day in Change a Shift\)/);
    });

    test('a range of only that day records nothing, so Save is off', () => {
        const { rest } = /** @type {any} */ (found);
        card(rest, rest);
        assert.equal(el('sickSaveBtn').disabled, true);
    });

    test('the receipt names it again, with how to remove the Rest Day Working', async () => {
        const { work, rest } = /** @type {any} */ (found);
        card(work, rest);
        _record = async () => ({ workingCount: 1, sundayCount: 0 });
        for (const fn of el('sickSaveBtn')._on.click ?? []) await fn({});
        assert.equal(_writes.length, 1, 'premise: the working day was saved');
        const line = `${realFormatDisplay(rest)} — rest day; the Rest Day Working recorded here was left as it is, as an absence on a rest day `
            + 'does not show on the Calendar (to remove it, select RDW on the day in Change a Shift)';
        assert.ok(el('sickFeedback').textContent.includes(line), el('sickFeedback').textContent);
    });

    // THE COUNT ON THE ABSENCE RECEIPT IS THE DAYS WRITTEN (test audit, 22 Dec 2026). An absence projection has no
    // leave lists, so `bookingTally`'s `recorded` is null and the receipt uses the writer's count. With that null turned
    // into arithmetic the count became 0 over a saved day, every suite green: the browser lane asks only for "Recorded".
    test('the receipt counts the day written — the real card, through the shared tally', async () => {
        const { m, work, rest } = /** @type {any} */ (found);
        card(work, rest);
        _record = async () => ({ workingCount: 1, sundayCount: 0 });
        for (const fn of el('sickSaveBtn')._on.click ?? []) await fn({});
        assert.equal(_writes.length, 1, 'premise: the working day was saved');
        assert.ok(el('sickFeedback').textContent.includes(`Recorded 1 absence day for ${m.name}`), el('sickFeedback').textContent);
    });
});

// P. EVERY SPARE FIGURE IS THE BOOKING'S REAL CHARGE (external review of v26.58). The REAL AL card, an INVENTED member.
// Three ways the Spare line or the receipt said a figure the booking does not charge:
//   · a Spare week with Wednesday to Saturday booked, booked Monday to Saturday: the line said "they use 2 days" (the
//     week uses 4, the booking none), and the receipt "No new days" over Monday and Tuesday, newly written;
//   · one Spare day already booked, booked again: "It still uses 1 day" under "No days";
//   · a Spare turn saved on a working day beside a Spare week: the line counted it and capped it at four.
describe('P. the Spare line and the receipt say what the booking charges', () => {
    beforeEach(() => { _realWorkingDate = true; });
    /** A Monday to Saturday all Spare on the base roster, the Monday after it a worked day, from February 2027. */
    const spareWeekAfter = (/** @type {any} */ m) => {
        for (let i = 0; i < 400; i++) {
            const mon = new Date(2027, 1, 1 + i);
            if (mon.getDay() !== 1) continue;
            const week = Array.from({ length: 6 }, (_, k) => iso10(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + k)));
            const next = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 7);
            if (week.every(d => getBaseShift(m, parseISODate(d)) === 'SPARE') && works(m, iso10(next)) && !isBankHoliday(next)) {
                return { week, nextMon: iso10(next), sun: iso10(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)) };
            }
        }
        return null;
    };
    const QS = inventedCea(m => spareWeekAfter(m) !== null);
    const W = /** @type {any} */ (spareWeekAfter(QS));
    onRosterForEachTest(QS);
    const leave = (/** @type {string} */ date) => ({ id: `p-${date}`, memberName: QS.name, date, type: 'annual_leave', value: 'AL',
        replacedType: 'spare_shift', source: 'manual', createdAt: { seconds: 1_790_000_000 } });
    /** The real card on `QS`, `saved` on record, the range `from`–`to` picked. @param {any[]} saved */
    const card = (/** @type {string} */ from, /** @type {string} */ to, saved) => {
        _allOv = saved; _ovMap = new Map(saved.map(o => [o.date, o]));
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(QS.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = from; el('alTo').value = to;
        for (const fn of el('alTo')._on.change ?? []) fn();
        return el('alPreview').innerHTML;
    };

    test('premise: a Spare week with a worked Monday after it on the main line', () => { assert.ok(W); });

    test('Wednesday to Saturday booked, Monday to Saturday booked again: the line\'s figure is the new days\', none', () => {
        const html = card(W.week[0], W.week[5], W.week.slice(2).map(leave));
        assert.match(html, /<strong>No days<\/strong>/, 'premise: the headline charges nothing');
        assert.match(html, /Also: 4 already booked; <br>2 days recorded at no cost/);
        assert.ok(html.includes('A Spare week uses at most 4 days of annual leave, counting the days already booked that week, so the 2 new days use none.'), html);
        assert.doesNotMatch(html, /use 2 days/);
    });

    test('…and the receipt says the two new days were recorded, at no cost', async () => {
        card(W.week[0], W.week[5], W.week.slice(2).map(leave));
        _record = async () => ({ workingCount: 6, sundayCount: 0 });
        await save();
        assert.equal(_writes.length, 1, 'premise: the booking was saved');
        assert.match(el('alFeedback').textContent, new RegExp(`Recorded 2 new days of Annual Leave for ${QS.name} at no cost \\(4 already booked\\)`));
        assert.doesNotMatch(el('alFeedback').textContent, /No new days/);
    });

    test('a whole new Spare week: four days charged, and the two past the four said as recorded at no cost, before and after', async () => {
        const html = card(W.week[0], W.week[5], []);
        assert.match(html, /<strong>4 days<\/strong>/);
        assert.match(html, /Also: 2 days recorded at no cost/);
        _record = async () => ({ workingCount: 6, sundayCount: 0 });
        await save();
        assert.match(el('alFeedback').textContent, new RegExp(`Recorded 4 days of Annual Leave for ${QS.name} \\(\\+ 2 days at no cost\\)`));
    });

    test('one Spare day already booked, booked again: the line does not say it still uses a day', () => {
        const html = card(W.week[0], W.week[0], [leave(W.week[0])]);
        assert.match(html, /<strong>No days<\/strong>/, 'premise: the headline charges nothing');
        assert.ok(html.includes('This is a Spare day — on standby, with the shift not yet assigned. It is already booked, so booking it again uses no more annual leave.'), html);
        assert.doesNotMatch(html, /still uses 1 day/);
    });

    test('a Spare turn saved on the worked Monday after the week is charged one, uncapped, in the line as in the headline', () => {
        const turn = { id: 'p-turn', memberName: QS.name, date: W.nextMon, type: 'spare_shift', value: 'SPARE', source: 'manual', createdAt: { seconds: 1_790_000_000 } };
        const html = card(W.week[0], W.nextMon, [turn]);
        assert.match(html, /<strong>5 days<\/strong>/, 'premise: the week\'s four and the turn\'s one');
        assert.ok(html.includes('7 of these days are Spare days — on standby, with the shift not yet assigned. A Spare week uses at most 4 days of annual leave, so they use 5 days.'), html);
    });
});

// Q. THE SPARE LINE FOLLOWS THE GRADE HELD ON THE DAY, AS THE CAP DOES (external review of v26.58, "suspected"). It
// read today's `role`, so somebody who was a CEA that week and is a Dispatcher now had their Spare week capped at four
// with no line saying why the headline counted fewer days than were booked.
describe('Q. the Spare line follows the grade held on the booked days', () => {
    beforeEach(() => { _realWorkingDate = true; });
    const spareWeekOf = (/** @type {any} */ m) => {
        for (let i = 0; i < 400; i++) {
            const mon = new Date(2027, 1, 1 + i);
            if (mon.getDay() !== 1) continue;
            const week = Array.from({ length: 6 }, (_, k) => iso10(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + k)));
            if (week.every(d => getBaseShift(m, parseISODate(d)) === 'SPARE')) return week;
        }
        return null;
    };
    const CEA = inventedCea(m => spareWeekOf(m) !== null);
    const week = /** @type {string[]} */ (spareWeekOf(CEA));
    // A CEA until the end of 2027, a Dispatcher after it — invented, as every member here.
    const QD = { ...CEA, role: 'Dispatcher', roleHistory: [{ role: 'CEA', until: new Date(2027, 11, 31) }] };
    onRosterForEachTest(QD);

    test('a Spare week booked whole while a CEA says the cap, whatever the grade today', () => {
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(QD.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = week[0]; el('alTo').value = week[5];
        for (const fn of el('alTo')._on.change ?? []) fn();
        const html = el('alPreview').innerHTML;
        assert.match(html, /<strong>4 days<\/strong>/, 'premise: capped at four by the grade held that week');
        assert.ok(html.includes('A Spare week uses at most 4 days of annual leave, so they use 4 days.'), html);
    });
});

// Q. A DAY IN LIEU TAKEN BACK IS NAMED BESIDE THE COUNT, FROM THE PREVIEW'S OWN TALLY (`bookingTally`). The REAL AL
// card, an INVENTED member due at work on Boxing Day and the Monday after it, 2026, with Rest Day Working saved on
// Boxing Day: leave over it costs 2026 nothing and 2027 its day in lieu. The receipt once said "Recorded 0 days" for
// it alone, as if nothing were written; then, for a range with the Monday, "Recorded 2 days" under a preview of "1 day".
describe('Q. leave over a worked Boxing Day: the receipt gives the preview’s count and names the day in lieu', () => {
    beforeEach(() => { _realWorkingDate = true; });
    const BOX = '2026-12-26', MON = '2026-12-28';
    const works = (/** @type {any} */ m, /** @type {number} */ day) => { const s = getPatternShift(m, new Date(2026, 11, day)); return !isRestShift(s) && s !== 'SPARE'; };
    const QB = inventedCea(m => works(m, 26) && works(m, 28));
    onRosterForEachTest(QB);

    /** Book `from`–`to` on the real card over the Boxing Day RDW; the preview's HTML and the receipt's text. */
    async function book(/** @type {string} */ from, /** @type {string} */ to, /** @type {number} */ written, /** @type {any[]} */ also = []) {
        const rdw = { id: 'q-box', memberName: QB.name, date: BOX, type: 'rdw', value: '06:00-14:00', source: 'manual', createdAt: { seconds: 1_790_000_000 } };
        _allOv = [rdw, ...also]; _ovMap = new Map(_allOv.map(o => [o.date, o]));
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(QB.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = from; el('alTo').value = to;
        for (const fn of el('alTo')._on.change ?? []) fn();
        const preview = el('alPreview').innerHTML;
        _record = async () => ({ workingCount: written, sundayCount: 0 });
        await save();
        assert.equal(_writes.length, 1, 'premise: the booking was saved');
        return { preview, said: el('alFeedback').textContent };
    }

    test('Boxing Day alone: "No days", as the preview says, naming Boxing Day and its day in lieu — never "Recorded 0 days"', async () => {
        const { preview, said } = await book(BOX, BOX, 1);
        assert.match(preview, /<strong>No days<\/strong>/, `premise: the preview charges nothing — ${preview}`);
        assert.match(preview, /day of leave in lieu earned by working it is taken back/, 'premise: the preview says the day in lieu goes');
        assert.doesNotMatch(said, /Recorded 0 days/, said);
        assert.ok(said.includes(`No days of Annual Leave charged for ${QB.name} — Boxing Day recorded as leave, so the day of leave in lieu earned by working it is taken back`), said);
    });

    test('Boxing Day with a Monday already booked: nothing new is charged, and the receipt says the Monday was already booked', async () => {
        const held = { id: 'q-mon', memberName: QB.name, date: MON, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: { seconds: 1_790_000_000 } };
        const { said } = await book(BOX, MON, 2, [held]);
        assert.ok(said.includes(`No new days of Annual Leave charged for ${QB.name} (1 already booked) — Boxing Day recorded as leave`), said);
    });

    test('Boxing Day and the Monday: "Recorded 1 day", as the preview says, the Boxing Day named apart — never "Recorded 2 days"', async () => {
        const { preview, said } = await book(BOX, MON, 2);
        assert.match(preview, /<strong>1 day<\/strong>/, `premise: the preview charges the Monday — ${preview}`);
        assert.doesNotMatch(said, /Recorded 2 days/, said);
        assert.ok(said.includes(`Recorded 1 day of Annual Leave for ${QB.name} — Boxing Day recorded as leave, so the day of leave in lieu earned by working it is taken back`), said);
    });
});

// R. …AND COUNTED ONCE (review of v26.72). A Dispatcher's leave on a bank holiday they are rostered to work cost a day AND
// took back the day in lieu, so the day was in `charged` and in the lieu list both: the preview said "1 day" and the
// receipt "Recorded 2 days". Since 29 Nov 2026 (owner) a Dispatcher's days in lieu are the clerks' `lieuDays`
// (al-contract.js), which leave does not move: the day is one charged day, and nothing is said to be taken back. An
// INVENTED Dispatcher, due at work on a 2026 bank holiday, through the REAL AL card.
describe("R. a Dispatcher’s worked bank holiday: the receipt counts the day once, as the preview does", () => {
    beforeEach(() => { _realWorkingDate = true; });
    const BANK_HOLIDAYS = ['2026-05-04', '2026-05-25', '2026-08-31'];
    /** @type {{ m: any, date: string }|null} */
    let found = null;
    for (let w = 1; w <= CONFIG.DISPATCHER_ROSTER_WEEKS && !found; w++) {
        const m = { name: 'Q. Example', currentWeek: w, rosterType: 'dispatcher', role: 'Dispatcher' };
        const date = BANK_HOLIDAYS.find(d => { const s = getPatternShift(m, parseISODate(d)); return !isRestShift(s) && s !== 'SPARE'; });
        if (date) found = { m, date };
    }
    if (!found) throw new Error('no week of the Dispatcher line works a 2026 bank holiday');
    const { m: QR, date: BH } = found;
    onRosterForEachTest(QR);

    test('the receipt is "Recorded 1 day", with no day in lieu named — never "Recorded 2 days"', async () => {
        _allOv = []; _ovMap = new Map();
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(QR.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = BH; el('alTo').value = BH;
        for (const fn of el('alTo')._on.change ?? []) fn();
        const preview = el('alPreview').innerHTML;
        assert.match(preview, /<strong>1 day<\/strong>/, `premise: the preview charges one day — ${preview}`);
        assert.doesNotMatch(preview, /taken back/, 'no day in lieu goes with it');
        _record = async () => ({ workingCount: 1, sundayCount: 0 });
        await save();
        assert.equal(_writes.length, 1, 'premise: the booking was saved');
        const said = el('alFeedback').textContent;
        assert.doesNotMatch(said, /Recorded 2 days/, said);
        assert.match(said, new RegExp(`Recorded 1 day of Annual Leave for ${QR.name}`), said);
        assert.doesNotMatch(said, /taken back/, said);
    });
});

// S. THE PREVIEW AND THE RECEIPT NAME THE SAME DAYS, EACH KIND IN ITS OWN WORDS (review, 30 Nov 2026). The preview named
// every day the projection skipped; the receipt only the rest days it ASKED about (`answeredFree`). So a working day
// holding a rest day recorded on it (a `correction`) and a base-rest Sunday were named before Save and not after it, and
// a rest day already holding free leave was "nothing recorded" in the preview but "the leave already recorded here
// stays" in the receipt. One list now feeds both (`rangeSkippedDays`, admin-al-projection.js). An INVENTED member.
describe('S. the leave card’s preview and receipt name the same skipped days, and a day holding leave differently', () => {
    beforeEach(() => { _realWorkingDate = true; });
    /** A Monday-to-Sunday week of `m`'s with two working weekdays, a rest weekday and a rest Sunday. @param {any} m */
    const weekOf = (m) => {
        for (let i = 0; i < 20; i++) {
            const mon = new Date(2026, 8, 7 + i * 7);
            const days = Array.from({ length: 7 }, (_, k) => iso10(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + k)));
            const workDays = days.slice(0, 6).filter(d => works(m, d) && !isBankHoliday(parseISODate(d)));
            const restDays = days.slice(0, 6).filter(d => isRestShift(getBaseShift(m, parseISODate(d))));
            if (workDays.length >= 2 && restDays.length >= 1 && isRestShift(getBaseShift(m, parseISODate(days[6])))) {
                return { days, work: workDays[0], setRest: workDays[1], freeLeave: restDays[0], sunday: days[6] };
            }
        }
        return null;
    };
    const QS = inventedCea(m => weekOf(m) !== null);
    const W = /** @type {any} */ (weekOf(QS));
    onRosterForEachTest(QS);

    test('premise: a week with two working weekdays, a rest weekday and a rest Sunday', () => { assert.ok(W); });

    test('every day the preview names is named by the receipt, and leave already on a rest day is said to stay in both', async () => {
        const rec = (/** @type {string} */ date, /** @type {any} */ o) => ({ id: `s-${date}`, memberName: QS.name, date, source: 'manual',
            createdAt: { seconds: 1_790_000_000 }, ...o });
        const setRest = rec(W.setRest, { type: 'correction', value: 'RD' });          // a rest day recorded on a working day
        const freeLeave = rec(W.freeLeave, { type: 'annual_leave', value: 'AL' });     // leave on a base rest day, free
        _allOv = [setRest, freeLeave];
        _ovMap = new Map([[W.setRest, setRest], [W.freeLeave, freeLeave]]);
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(QS.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = W.days[0]; el('alTo').value = W.days[6];
        for (const fn of el('alTo')._on.change ?? []) fn();
        const preview = el('alPreview').innerHTML;
        // The preview's two lists, by kind: the bare rest days, and those where leave already stands.
        const listAfter = (/** @type {RegExp} */ head) => [...((preview.match(head)?.[1] ?? '').matchAll(/<span class="keep-whole">([^<]+?)[,;.]?<\/span>/g))].map(x => x[1]);
        const bare = listAfter(/not counted, nothing recorded: ((?:<span class="keep-whole">[^<]+<\/span> ?)+)/);
        const kept = listAfter(/not counted, the leave already recorded there stays: ((?:<span class="keep-whole">[^<]+<\/span> ?)+)/);
        assert.ok(bare.includes(fmtPeriodDate(W.setRest)) && bare.includes(fmtPeriodDate(W.sunday)), `premise: the preview names both — ${preview}`);
        assert.deepEqual(kept, [fmtPeriodDate(W.freeLeave)], `the leave already on a rest day is named as staying — ${preview}`);
        assert.doesNotMatch(preview, /<\/span>[,;:.]/, 'no comma or full stop is left where a line may break before it');
        assert.ok(!bare.includes(fmtPeriodDate(W.freeLeave)), 'never "nothing recorded" of a day holding leave');

        _record = async () => ({ workingCount: 1, sundayCount: 0 });
        await save();
        const said = el('alFeedback').textContent;
        // Every day the preview named, the receipt names — the same kind in the same kind of words.
        const isoOf = (/** @type {string} */ shown) => W.days.find((/** @type {string} */ d) => fmtPeriodDate(d) === shown);
        for (const d of bare.map(isoOf)) assert.ok(said.includes(`${d} — rest day — no leave needed, nothing to record`), `${d} not in the receipt: ${said}`);
        assert.ok(said.includes(`${W.freeLeave} — rest day — the leave already recorded here stays`), said);
    });
});

// S2. A SUNDAY THE PERSON IS RECORDED AS WORKING IS NOT A REST DAY (Admin audit, 27 Dec 2026). A range leaves the turn as it
// is (owner decision), and both cards then called the day a rest day: "nothing recorded" of a day the Calendar goes on
// showing as Rest Day Working, and the Pay Calculator goes on offering. Both REAL cards; the member is invented.
describe('S2. both range cards name a Sunday left worked, and say what to do about it', () => {
    beforeEach(() => { _realWorkingDate = true; });
    const QW = inventedCea(m => works(m, '2026-10-05') && isRestShift(getBaseShift(m, parseISODate('2026-10-04'))));
    onRosterForEachTest(QW);
    const SUN = '2026-10-04', MON = '2026-10-05';
    /** @param {'al'|'sick'} prefix @param {{ type: string, value: string }} held @returns {string} the preview's words */
    const card = (prefix, held) => {
        const turn = { id: 's2', memberName: QW.name, date: SUN, source: 'roster_import', ...held };
        _ovMap = new Map([[SUN, turn]]); _allOv = [turn];
        for (const id of ['From', 'To', 'Preview', 'SaveBtn', 'Feedback']) el(prefix + id);
        const deps = { syncMemberDisplay() {}, syncSickMemberDisplay() {}, populateMemberDropdown() {}, updateALBanner() {}, updateALBookedBox() {},
            updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin', showALConfirm() {}, hideALConfirm() {},
            showInChangeAShift() {} };
        if (prefix === 'al') initALSection(/** @type {any} */ ({ ...deps, alMember: memberSelect(QW.name) }));
        else initSickSection(/** @type {any} */ ({ ...deps, sickMember: memberSelect(QW.name) }));
        el(prefix + 'From').value = SUN; el(prefix + 'To').value = MON;
        for (const fn of el(prefix + 'To')._on.change ?? []) fn();
        return el(prefix + 'Preview').innerHTML.replace(/<[^>]+>/g, '');
    };
    for (const prefix of /** @type {Array<'al'|'sick'>} */ (['al', 'sick'])) {
        test(`${prefix === 'al' ? 'leave' : 'absence'}: named in the preview and the receipt, and never as a rest day`, async () => {
            const said = card(prefix, { type: 'rdw', value: '09:00-17:00' });
            assert.ok(said.includes(`${fmtPeriodDate(SUN)} still shows Rest Day Working: change it in Change a Shift if it won’t be worked`), said);
            assert.doesNotMatch(said, /rest days? (skipped|not counted)/);
            _record = async () => ({ workingCount: 1, sundayCount: 0 });
            for (const fn of el(prefix + 'SaveBtn')._on.click ?? []) await fn({});
            const receipt = el(prefix + 'Feedback').textContent;
            assert.ok(receipt.includes('still shows Rest Day Working: change it in Change a Shift if it won’t be worked'), receipt);
            assert.doesNotMatch(receipt, /rest day —/, receipt);
        });
    }
    test('a Spare turn is called one, and a Sunday resting by a record is a rest day as before', () => {
        assert.match(card('sick', { type: 'spare_shift', value: 'SPARE' }), /still shows a Spare turn:/);
        const rest = card('al', { type: 'correction', value: 'RD' });
        assert.match(rest, /1 rest day not counted/);
        assert.doesNotMatch(rest, /still shows/);
    });
});

// T. THE CLERKS' ALLOWANCES NOT YET KNOWN (review, 30 Nov 2026). A failed or slow read of the stored allowances left the
// leave card checking a booking against the code's figure, so a stored LOWER figure let it go over with no bar; and the
// member's records could be granted before the figures arrived. The REAL card, an INVENTED member, the page's two
// answers about the figures stood in for (admin-override-store.js → `allowanceFiguresState`, `whenAllowanceFigures`).
const { setAllowanceFigures, clearAllowanceFigures } = await import('../al-allowance-figures.js');
describe('T. the leave card on an allowance the page has not got', () => {
    beforeEach(() => { _realWorkingDate = true; });
    const QT = inventedCea();
    onRosterForEachTest(QT);
    const [day] = (() => {
        for (const d = new Date(2027, 5, 1); ; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && !isBankHoliday(d) && works(QT, iso10(d))) return [iso10(d)];
        }
    })();
    /** The real card for QT with `state` as what the page knows; returns the bar's asks. @param {any} allowance */
    const card = (allowance) => {
        _allOv = []; _ovMap = new Map();
        /** @type {any[]} */ const asks = [];
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(QT.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm: (/** @type {any} */ q) => { asks.push(q); }, hideALConfirm() {}, showInChangeAShift() {}, allowance }));
        el('alFrom').value = day; el('alTo').value = day;
        for (const fn of el('alTo')._on.change ?? []) fn();
        _record = async () => ({ workingCount: 1, sundayCount: 0 });
        return asks;
    };

    test('unchecked: the same day stops at the bar, which says the sheet could not be checked — and is asked again when it can be', async () => {
        let state = 'unchecked';
        const asks = card({ state: () => state, whenReady: async () => state });
        await save();
        assert.equal(_writes.length, 0, 'a booking checked against a figure the page has not got went through in silence');
        assert.equal(asks.length, 1);
        assert.equal(asks[0].msg, `${QT.name}’s 2027 allowance couldn’t be checked against the clerks’ leave sheet`);
        const recheck = asks[0].recheck;
        assert.equal(typeof recheck, 'function', 'the bar is handed the check to run again');
        state = 'loaded';
        assert.equal(recheck(), null, 'on the figures once they land, it fits');
    });

    test('checking: the save waits for the figures, then checks on what arrived', async () => {
        let state = 'checking';
        /** @type {(s: string) => void} */ let land = () => {};
        const asks = card({ state: () => state, whenReady: () => new Promise(r => { land = (s) => { state = s; r(s); }; }) });
        const pressed = save();
        await new Promise(r => setImmediate(r));
        assert.equal(_writes.length, 0, 'nothing written while the figures are on their way');
        assert.equal(el('alSaveBtn').disabled, true, 'and Save is locked meanwhile');
        await save();
        assert.equal(_writes.length, 0, 'a second press while waiting writes nothing');
        land('loaded');
        await pressed;
        assert.deepEqual([asks.length, _writes.length], [0, 1], 'landed and inside the allowance: booked, once');
    });

    // B3 (admin audit, 16 Dec 2026): "Save anyway" pressed on "couldn't be checked" while a fresh read is out. The save
    // waits for it — and the bar's own re-check redraws only a bar still up — so a LOWER stored figure landing in that
    // wait was saved past unasked. A press that waited is asked again when what landed is a real overage.
    /** Raise "couldn't be checked", press Save anyway during a read, land `rows` as `landed`; returns the asks.
     *  @param {any[]} rows @param {string} [landed] */
    const confirmThenLand = async (rows, landed = 'loaded') => {
        let state = 'unchecked';
        /** @type {() => void} */ let land = () => {};
        const asks = card({ state: () => state, whenReady: () => state === 'checking'
            ? new Promise(r => { land = () => { setAllowanceFigures(rows, { names: [QT.name] }); state = landed; r(state); }; })
            : Promise.resolve(state) });
        await save();
        assert.equal(asks.length, 1, 'premise: the bar says the sheet could not be checked');
        state = 'checking';
        asks.at(-1).resume();
        await new Promise(r => setImmediate(r));
        assert.equal(_writes.length, 0, 'premise: the press waits for the figures');
        land();
        for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
        return asks;
    };

    test('"Save anyway" during the wait: a lower figure landing is asked about, not saved past', async () => {
        try {
            const asks = await confirmThenLand([{ memberName: QT.name, year: 2027, allowance: 0, source: 'leave_sheet' }]);
            assert.equal(_writes.length, 0, 'the clerks’ figure puts the day over: nothing saved unasked');
            assert.equal(asks.length, 2, 'the bar asks again, on the figure that arrived');
            assert.equal(asks[1].msg, `${QT.name} will be 1 day over their 2027 annual leave allowance`);
            asks.at(-1).resume();   // agreed on the real figure: that press saves
            for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
            assert.equal(_writes.length, 1);
        } finally { clearAllowanceFigures(); }
    });

    test('CONTROL: the figures land and the day fits — the press saves, asked nothing more', async () => {
        try {
            const asks = await confirmThenLand([]);
            assert.deepEqual([asks.length, _writes.length], [1, 1]);
        } finally { clearAllowanceFigures(); }
    });

    test('CONTROL: the overage agreed to is the one that lands — the press saves, not asked twice', async () => {
        const rows = [{ memberName: QT.name, year: 2027, allowance: 0, source: 'leave_sheet' }];
        try {
            setAllowanceFigures(rows, { names: [QT.name] });   // held from an earlier read: the bar says "1 day over"
            const asks = await confirmThenLand(rows);
            assert.equal(asks[0].msg, `${QT.name} will be 1 day over their 2027 annual leave allowance`, 'premise');
            assert.deepEqual([asks.length, _writes.length], [1, 1]);
        } finally { clearAllowanceFigures(); }
    });

    test('CONTROL: the read fails again — "couldn’t be checked" is what was agreed to, so it is not asked twice', async () => {
        const asks = await confirmThenLand([], 'failed');
        assert.deepEqual([asks.length, _writes.length], [1, 1]);
    });
});

// U. ADMIN AUDIT, 16 DEC 2026 — the picker's day kinds, and the wait for the clerks' figures.
describe('U. the picker and the wait', () => {
    test('the day kinds are drawn from READ records only — an unread member gets none, as the preview refuses figures', () => {
        // Teeth: dropping `|| !hasOverrideAuthorityFor(member)` paints a day already holding leave as the roster's
        // shift until the read lands.
        wire();
        _authority = false;
        assert.equal(_pickerOpts.dayKinds(['2026-10-05']).size, 0);
        _authority = true;
        assert.equal(_pickerOpts.dayKinds(['2026-10-05']).size, 1, 'CONTROL: read, the day has its kind');
    });

    test('the member\'s day map is built once per cache, not on every hover redraw — and again when the cache changes', () => {
        wire();
        _allOv = [];
        _pickerOpts.dayKinds(['2026-10-05']);
        _pickerOpts.dayKinds(['2026-10-06']);
        _pickerOpts.dayKinds(['2026-10-07']);
        assert.equal(_mapBuilds, 1, 'three hover redraws, one pass over the cache');
        _allOv = [];   // the store replaced its array: a save or a read landed
        _ovMap = new Map([['2026-10-05', { type: 'annual_leave', value: 'AL' }]]);
        assert.equal(_pickerOpts.dayKinds(['2026-10-05']).get('2026-10-05'), 'al', 'a stale map would still say the roster\'s shift');
        assert.equal(_mapBuilds, 2);
    });

    test('a caller\'s redraw repaints the picker\'s days with the preview', () => {
        // Teeth: returning `updatePreview` bare leaves the previous member's kinds on the month after a switch.
        const { section } = wire();
        const before = _pickerRefreshes;
        section.updatePreview();
        assert.equal(_pickerRefreshes, before + 1);
    });

    describe('the wait for the clerks\' figures', () => {
        /** Wire with a wait the test releases. */
        const waiting = () => {
            /** @type {() => void} */ let land = () => {};
            const w = wire({ cfg: { allowance: { state: () => 'checking', whenReady: () => new Promise(r => { land = () => r(undefined); }) } } });
            setRange(w.section, '2026-10-05', '2026-10-06');
            return { ...w, land: () => land() };
        };

        test('Save says it is checking while it waits, and says Record again after', async () => {
            const { land } = waiting();
            const pressed = save();
            assert.deepEqual([el('alSaveBtn').textContent, el('alSaveBtn').disabled], ['Checking…', true]);
            land(); await pressed;
            assert.equal(el('alSaveBtn').textContent, 'Record Annual Leave');
            assert.equal(_writes.length, 1);
        });

        test('another member picked during the wait: nothing is written for the member who was on screen', async () => {
            // Teeth (G1): without the post-wait guard the captured member's range is written after the screen
            // moved on — leave booked on a colleague nobody is looking at.
            const { sel, land } = waiting();
            const pressed = save();
            sel.value = 'Someone Else';
            land(); await pressed;
            assert.equal(_writes.length, 0);
            assert.equal(el('alSaveBtn').textContent, 'Record Annual Leave', 'the label is restored on the early return too');
        });

        test('the range changed during the wait: nothing is written', async () => {
            const { land } = waiting();
            const pressed = save();
            el('alTo').value = '2026-10-09';
            land(); await pressed;
            assert.equal(_writes.length, 0);
        });
    });

    test('a range with nothing to book sets no Sunday as a rest day — a correction is written only beside a booking', () => {
        // Teeth (G8): dropping `toWrite > 0 ?` names a worked Sunday the writer will never touch.
        const pick = () => {
            for (const m of LINE) {
                for (let i = 0; i < 365; i++) {
                    const sun = new Date(2026, 9, 4 + i);
                    if (sun.getDay() === 0 && works(m, iso10(sun))) {
                        return { m, dates: [-1, 0, 1].map(k => iso10(new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + k))) };
                    }
                }
            }
            return null;
        };
        const found = pick();
        assert.ok(found, 'premise: some member works a Sunday');
        const { m, dates } = /** @type {any} */ (found);
        /** @type {any[]} */ const drawn = [];
        const renderReady = (/** @type {any} */ ctx) => { drawn.push([ctx.sundays, ...ctx.sundayNotes.map((/** @type {string} */ w) => w.replace(/<[^>]+>/g, ''))]); return ''; };
        _restDays = new Set(dates);   // every day a rest day: nothing to book
        const { section } = wire({ member: m.name, cfg: { renderReady } });
        setRange(section, dates[0], dates[2]);
        // …so the shift STAYS, and is said to: called a rest day, somebody asking for that Sunday off was told they had it (27 Dec 2026).
        assert.deepEqual(drawn.at(-1), [[dates[1]], `${fmtPeriodDate(dates[1])} still shows a shift: change it in Change a Shift if it won’t be worked`]);
        _restDays = new Set([dates[0], dates[2]]);   // CONTROL: the Sunday itself booked → named
        section.updatePreview();
        assert.deepEqual(drawn.at(-1), [[dates[1]], '1 rostered Sunday set as a rest day (Sundays aren’t contracted)']);
    });
});

// V. A CHANGE OF DATES OR OF MONTH REACHES THE REST OF THE CARD (24 Dec 2026). Every case above hands the two cards inert
// handles, so what a card does with a new range — take down its own over-allowance question, whose "Save anyway" would
// otherwise book the NEW range unchecked, and redraw the figures and the list for the dates now on screen — could go.
describe('V. the real cards, when the range or the month on show changes', () => {
    /** @type {string[]} */ let did = [];
    const note = (/** @type {string} */ what) => (/** @type {any[]} */ ...a) => { did.push([what, ...a].join(' ')); };
    const deps = () => ({ alMember: memberSelect(MEMBER), sickMember: memberSelect(MEMBER), syncMemberDisplay() {}, syncSickMemberDisplay() {},
        populateMemberDropdown() {}, updateALBanner: note('banner'), updateALBookedBox: note('leave list'),
        updateSickBookedBox: note('absence list'), refreshLeaveViews: note('everything'), setALPickerYear: note('year'), getCurrentUser: () => 'A. Admin',
        showALConfirm() {}, hideALConfirm: note('hide'), showInChangeAShift() {} });
    const wired = (/** @type {string} */ prefix, /** @type {(d: any) => any} */ init) => {
        for (const id of ['From', 'To', 'Preview', 'SaveBtn', 'Feedback']) el(prefix + id);
        init(deps());
        did = [];
    };

    test('Annual Leave: a new range hides its question, then redraws the banner and the list; so does a new year on the picker', () => {
        wired('al', initALSection);
        el('alFrom').value = '2026-10-05'; el('alTo').value = '2026-10-06';
        for (const fn of el('alTo')._on.change ?? []) fn();
        assert.deepEqual(did, ['hide', 'banner', 'leave list']);
        did = [];
        _pickerOpts.onViewYearChange(2027);
        assert.deepEqual(did, ['year 2027', 'banner', 'leave list'], 'the year is recorded before anything is drawn for it');
    });

    test('Absence: a new range hides its question and redraws its list; it states no yearly figure, so it hears of no year', () => {
        wired('sick', initSickSection);
        el('sickFrom').value = '2026-10-05'; el('sickTo').value = '2026-10-06';
        for (const fn of el('sickFrom')._on.change ?? []) fn();
        assert.deepEqual(did, ['hide', 'absence list']);
        assert.equal(_pickerOpts.onViewYearChange, undefined);
    });
});

// W. WHAT ELSE A BOOKING DOES AND SAYS (24 Dec 2026). Each of these could go with this file green.
describe('W. a range that is refused, a save that lands late, and a staged change it cleared', () => {
    test('a range the card refuses says why, and cannot be saved', () => {
        const { section } = wire({ cfg: { validateRange: (/** @type {string[]} */ dates) => (dates.length > 366 ? 'Maximum range is 1 year.' : null) } });
        setRange(section, '2026-10-05', '2026-10-06');
        assert.equal(el('alSaveBtn').disabled, false, 'premise: a range it takes can be saved');
        setRange(section, '2026-10-05', '2027-12-05');
        assert.deepEqual([el('alPreview').className, el('alPreview').textContent, el('alSaveBtn').disabled],
            ['al-preview error', 'Maximum range is 1 year.', true]);
    });

    test('a save that lands after the next range has been picked leaves that range, and the week on screen, alone', async () => {
        const { section, calls } = wire();
        setRange(section, '2026-10-05', '2026-10-06');
        /** @type {(v: any) => void} */ let land = () => {};
        _record = () => new Promise(r => { land = r; });
        const pressed = save();
        await new Promise(r => setImmediate(r));
        setRange(section, '2026-11-02', '2026-11-03');   // the next booking, begun while the first is sending
        land({ workingCount: 2 });
        await pressed;
        assert.deepEqual(_writes.map(w => w.dates), [['2026-10-05', '2026-10-06']], 'premise: the first range is what was saved');
        assert.match(el('alFeedback').textContent, /Recorded 2 days/, 'and it says so');
        assert.deepEqual([el('alFrom').value, el('alTo').value], ['2026-11-02', '2026-11-03'], 'the dates being picked were thrown away');
        assert.deepEqual(calls.jump, [], 'and Change a Shift was moved');
        assert.equal(calls.afterSave.length, 1, 'CONTROL: the figures are still redrawn');
    });

    test('a change staged in Change a Shift that the booking cleared is named — and when only part of the booking landed', async () => {
        const line = 'Your unsaved change to Mon 5 Oct in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.';
        const a = wire();
        setRange(a.section, '2026-10-05', '2026-10-06');
        _record = async () => (/** @type {any} */ ({ workingCount: 2, sundayCount: 0, cleared: ['2026-10-05'] }));
        await save();
        assert.ok(el('alFeedback').textContent.includes(line), el('alFeedback').textContent);
        mock.timers.tick(60_000);
        assert.equal(el('alFeedback').className, 'feedback success', 'a line naming a lost change does not fade');

        _els = {};
        const b = wire();
        setRange(b.section, '2026-10-05', '2026-10-06');
        _record = async () => { throw Object.assign(new Error('boom'), { partialCommit: true, cleared: ['2026-10-05'] }); };
        await save();
        assert.match(el('alFeedback').textContent, /some days may already be saved/);
        assert.ok(el('alFeedback').textContent.endsWith(line), el('alFeedback').textContent);
    });
});

// X. THE LEAVE CARD'S WORDS FOR CHRISTMAS AND FOR A SPARE WEEK OVER NEW YEAR. The rules are the projection's
// (admin-al-projection.test.mjs); that the REAL card says them was read by nothing in this lane.
describe('X. the leave card names Christmas, and says what each year pays for a Spare week over New Year', () => {
    beforeEach(() => { _realWorkingDate = true; });
    const NY = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    const QN = inventedCea(m => NY.every(d => getBaseShift(m, parseISODate(d)) === 'SPARE'));
    onRosterForEachTest(QN);
    const card = (/** @type {string} */ from, /** @type {string} */ to, /** @type {any[]} */ saved) => {
        _allOv = saved; _ovMap = new Map(saved.map(o => [o.date, o]));
        for (const id of ['alFrom', 'alTo', 'alPreview', 'alSaveBtn', 'alFeedback']) el(id);
        initALSection(/** @type {any} */ ({ alMember: memberSelect(QN.name), syncMemberDisplay() {}, populateMemberDropdown() {},
            updateALBanner() {}, updateALBookedBox() {}, updateSickBookedBox() {}, refreshLeaveViews() {}, setALPickerYear() {}, getCurrentUser: () => 'A. Admin',
            showALConfirm() {}, hideALConfirm() {}, showInChangeAShift() {} }));
        el('alFrom').value = from; el('alTo').value = to;
        for (const fn of el('alTo')._on.change ?? []) fn();
        return el('alPreview').innerHTML;
    };

    test('Christmas Day and Boxing Day are named, never called rest days, and leave nothing to record', () => {
        const html = card('2026-12-25', '2026-12-26', []);
        assert.match(html, /<strong>No days<\/strong> of Annual Leave for .*\. <span class="preview-also">Also: Christmas Day and Boxing Day, never counted<\/span>$/);
        assert.equal(el('alSaveBtn').disabled, true);
    });

    test('the Monday of a week whose Wednesday to Saturday are booked: a day from 2026, a day back to 2027, before and after', async () => {
        // The four go in date order: Wed, Thu (2026), Fri, Sat (2027) before; Mon, Wed, Thu (2026) and Fri (2027) after.
        const saved = NY.slice(2).map(date => ({ id: `x-${date}`, memberName: QN.name, date, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: { seconds: 1_790_000_000 } }));
        const html = card(NY[0], NY[0], saved);
        assert.match(html, /<strong>1 day<\/strong> of Annual Leave/);
        assert.match(html, /1 day from 2026, 1 day back to 2027/);
        _record = async () => ({ workingCount: 1, sundayCount: 0 });
        await save();
        assert.equal(el('alFeedback').textContent, `✓ Recorded 1 day of Annual Leave for ${QN.name} — 1 day from 2026, 1 day back to 2027`);
    });
});

// W. A REFUSAL GOES WITH WHAT WAS REFUSED (27 Dec 2026): it stood beside other dates' preview, and a late one beside
// somebody else's with no name in it.
describe('W. a refused booking’s line', () => {
    /** The dates changed as the picker changes them: the inputs, then the event it fires. */
    const pickDates = (/** @type {string} */ from, /** @type {string} */ to) => { el('alFrom').value = from; el('alTo').value = to; for (const fn of el('alTo')._on.change) fn({}); };
    const refuse = () => { _record = async () => { throw new Error('network'); }; };

    test('it goes when the dates change, and not when the page merely redraws', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        refuse(); await save();
        assert.equal(el('alFeedback').textContent, '⚠ Couldn’t save — check your connection and try again.');
        section.updatePreview();
        assert.match(el('alFeedback').textContent, /Couldn’t save/, 'a redraw is not a new choice');
        pickDates('2026-11-02', '2026-11-03');
        assert.deepEqual([el('alFeedback').textContent, el('alFeedback').className], ['', 'feedback']);
    });

    test('a delete’s line on the same element, and a receipt, are not this card’s to clear', async () => {
        const { section } = wire();
        setRange(section, '2026-10-05', '2026-10-07');
        refuse(); await save();
        el('alFeedback').textContent = '⚠ Couldn’t delete — check your connection and try again.';   // the list below, since
        pickDates('2026-11-02', '2026-11-03');
        assert.match(el('alFeedback').textContent, /Couldn’t delete/);
        _record = async () => ({ workingCount: 2 });
        await save();
        pickDates('2026-11-09', '2026-11-10');
        assert.match(el('alFeedback').textContent, /Recorded 2 days/);
    });

    test('one that comes late names the person and the days, and only then', async () => {
        const { section, sel } = wire();
        for (const [move, said] of /** @type {Array<[() => void, string]>} */ ([
            [() => {}, '⚠ Couldn’t save — check your connection and try again.'],
            [() => { sel.value = 'S. Siexample'; }, `⚠ ${MEMBER}, Mon 5 – Wed 7 Oct: Couldn’t save — check your connection and try again.`],
            [() => { sel.value = MEMBER; el('alTo').value = '2026-10-06'; }, `⚠ ${MEMBER}, Mon 5 – Wed 7 Oct: Couldn’t save — check your connection and try again.`],
        ])) {
            sel.value = MEMBER;
            setRange(section, '2026-10-05', '2026-10-07');
            _record = async () => { move(); throw new Error('network'); };
            await save();
            assert.equal(el('alFeedback').textContent, said);
        }
    });
});

// X. "YOUR", NOT "THIS PERSON’S", TO A MEMBER (27 Dec 2026): both cards said it of the reader's own days.
describe('X. whose days they are', () => {
    test('a member is told of their own saved changes, a manager of somebody’s', async () => {
        for (const [whose, words] of /** @type {const} */ ([['your', 'your'], ['their', 'this person’s']])) {
            _authority = true; _loadFailed = false;
            const { section } = wire({ cfg: { whose: () => whose } });
            _authority = false;
            setRange(section, '2026-10-05', '2026-10-07');
            assert.equal(el('alPreview').textContent, `Loading ${words} saved changes…`);
            _loadFailed = 'error';
            await save();
            assert.equal(el('alFeedback').textContent, `⚠ Couldn’t load ${words} saved changes — open Saved Changes and select Try again.`);
        }
    });

    test('with nobody on the card, only somebody who may choose is told to', () => {
        wire({ member: '', cfg: { whose: () => 'your' } });
        assert.equal(el('alPreview').textContent, 'Not available for this account.');
        wire({ member: '', cfg: { whose: () => 'their' } });
        assert.equal(el('alPreview').textContent, 'Choose a name in Change a Shift first.');
    });
});

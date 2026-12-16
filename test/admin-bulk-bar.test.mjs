// @lane unit
// @ts-nocheck
/**
 * admin-bulk-bar.test.mjs — the week card's bulk bar (admin-bulk-bar.js), through its real listeners over a fake grid.
 *
 * The rule for when Apply is greyed out is admin-bulk-apply.test.mjs's; this is the wiring around it, by what a
 * wrong answer costs: a type applied to a day it may not take (a Sunday's leave or absence — layer 2 of the Sunday
 * rule), a press that stages nothing while saying it did, and a bar left armed with a type nobody can see. The page
 * path is e2e/admin-week-grid.spec.js. A hand-rolled DOM, as admin-week-editor.test.mjs's, so the no-dependency lane
 * keeps running on a bare checkout.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-bulk-bar.test.mjs
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Map<string, any>} */ const byId = new Map();

/** An element: classes, dataset, attributes and listeners, enough for the bar and a row. */
function makeEl(extra = {}) {
    const on = {};
    const el = {
        dataset: {}, style: {}, textContent: '', className: '', value: '', checked: false, disabled: false, hidden: false,
        _attrs: {}, _on: on,
        classList: {
            add(c)      { const s = new Set(el.className.split(' ').filter(Boolean)); s.add(c);    el.className = [...s].join(' '); },
            remove(c)   { const s = new Set(el.className.split(' ').filter(Boolean)); s.delete(c); el.className = [...s].join(' '); },
            contains(c) { return el.className.split(' ').includes(c); },
            toggle(c, v) { if (v === undefined ? el.classList.contains(c) : !v) el.classList.remove(c); else el.classList.add(c); },
        },
        setAttribute(k, v) { el._attrs[k] = String(v); },
        getAttribute(k) { return el._attrs[k] ?? null; },
        addEventListener(t, fn) { (on[t] ??= []).push(fn); },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        contains() { return true; },
        // `setStatus` builds a glyph's line as nodes: their text is what the line reads back.
        appendChild(c) { el.textContent += c.textContent; return c; },
        ownerDocument: { createElement: () => makeEl(), createTextNode: t => ({ textContent: t }) },
        ...extra,
    };
    return el;
}
const put = (id, el = makeEl()) => { byId.set(id, el); return el; };
globalThis.document = { getElementById: id => byId.get(id) ?? null };

/** A `.day-row` for `date`, with its tick box and its six type pills. @param {string} date @param {boolean} ticked */
function row(date, ticked) {
    const r = makeEl();
    r.className = 'day-row';
    r.dataset.date = date;
    const cb = makeEl({ closest: () => r });
    cb.checked = ticked;
    const pills = ['annual_leave', 'shift', 'rdw', 'sick', 'rest_day', 'other'].map(t => { const p = makeEl(); p.dataset.type = t; return p; });
    r.querySelector = sel => sel === '.day-cb' ? cb : null;
    r.querySelectorAll = sel => sel === '.type-pill-btn' ? pills : [];
    r._cb = cb;
    return r;
}

const { initBulkBar, updateBulkSelCount, resetBulkPills } = await import('../admin-bulk-bar.js');
const { teamMembers, getBaseShift, isWorkedShift } = await import('../roster-data.js');

const MEMBER = teamMembers.find(m => m.name === 'G. Miller');
const SATURDAY = '2027-01-09', SUNDAY = '2027-01-10', TUESDAY = '2027-01-12', WEDNESDAY = '2027-01-13';
/** The member's saved changes by date, as `buildMemberDateMap` answers them: none, unless a test puts one. */
let _dateMap = new Map();
/** @type {any[]} */ let rows = [];
const calls = { changed: 0, recount: 0 };
// The bar looks its controls and the grid up once, as it wires: they exist first, as on the page, and stay.
const grid = put('weekGrid');
grid.querySelectorAll = sel => sel === '.day-row' ? rows : sel === '.day-cb:checked' ? rows.filter(r => r._cb.checked).map(r => r._cb) : [];
for (const id of ['bulkTypePills', 'bulkApplyBtn', 'bulkTimeGroup', 'bulkStart', 'bulkEnd', 'bulkSelWorking', 'bulkSelMonFri']) put(id);
initBulkBar({
    memberDateMap: () => _dateMap,
    markChanged: () => { calls.changed++; },
    recount: () => { calls.recount++; updateBulkSelCount(); },
});

beforeEach(() => {
    rows = [row(SUNDAY, true), row(TUESDAY, true)];
    _dateMap = new Map();
    calls.changed = 0; calls.recount = 0;
    for (const id of ['bulkSelCount', 'bulkApplyHint', 'bulkApplyLabel', 'bulkFeedback']) put(id);
    put('fieldMember').value = MEMBER.name;
    resetBulkPills();
});

/** Arm `type` on the bar, through its delegated click. @param {string} type */
function arm(type) {
    const pill = makeEl(); pill.dataset.type = type;
    pill.closest = () => pill;
    for (const fn of byId.get('bulkTypePills')._on.click) fn({ target: { closest: () => pill } });
    return pill;
}
const apply = () => { for (const fn of byId.get('bulkApplyBtn')._on.click) fn({}); };

test('premise: the fixture week holds a Sunday and a worked Tuesday', () => {
    assert.ok(MEMBER, 'premise: the member is on the roster');
    assert.equal(new Date(2027, 0, 10).getDay(), 0);
    assert.ok(isWorkedShift(getBaseShift(MEMBER, new Date(2027, 0, 12))), 'premise: 12 Jan is worked');
    assert.equal(getBaseShift(MEMBER, new Date(2027, 0, 13)), 'RD', 'premise: 13 Jan is a weekday rest day');
});

test('the bar counts the ticked days, and Apply waits for a type, saying why', () => {
    updateBulkSelCount();
    assert.equal(byId.get('bulkSelCount').textContent, '2 days selected');
    assert.equal(byId.get('bulkApplyBtn').disabled, true);
    assert.equal(byId.get('bulkApplyHint').textContent, 'Choose a type for the ticked days');
    // A press anyway stages nothing and says what is missing.
    apply();
    assert.equal(byId.get('bulkFeedback').textContent.includes('Choose a type in step 2 first'), true);
    assert.equal(rows.some(r => r.dataset.type), false);
});

test('Absent applied to a Sunday and a worked day stages only the worked day, and names the Sunday (layer 2)', () => {
    const pill = arm('sick');
    assert.equal(pill.getAttribute('aria-pressed'), 'true');
    assert.equal(byId.get('bulkApplyBtn').disabled, false, 'a working day among the ticked ones: Apply can act');
    apply();
    assert.equal(rows[0].dataset.type, undefined, 'the Sunday is left alone');
    assert.equal(rows[1].dataset.type, 'sick');
    assert.equal(calls.changed, 1, 'the staged rows changed, once');
    assert.ok(calls.recount >= 1, 'the editor recounts the grid');
    // Said BESIDE the bar that was pressed, as a receipt — not at the card's foot, ~560px below it.
    const said = byId.get('bulkFeedback');
    assert.match(said.textContent, /^✓ .*Sunday skipped \(not a contracted day\)/);
    assert.match(said.className, /\bsuccess\b/);
});

test('resetBulkPills disarms the bar, so a later press applies nothing', () => {
    arm('annual_leave');
    resetBulkPills();
    assert.equal(byId.get('bulkApplyLabel').textContent, 'Apply to ticked days');
    apply();
    assert.equal(rows.some(r => r.dataset.type), false);
    assert.equal(calls.changed, 0);
});

// ── A SHIFT SWAPPED ONTO A REST DAY IS A WORKING DAY (`isWorkingDate`, the cards' rule) ─────────────────
// The bar reads the member's saved changes, so a rest day that now holds a shift — a swap with a colleague — is
// work: Absent is recorded there, and "Working days" ticks it. Read off the base roster alone, both passed it by.
const swappedIn = () => new Map([[WEDNESDAY, { id: 'sw', memberName: MEMBER.name, date: WEDNESDAY, type: 'shift', value: '06:20-14:20' }]]);

test('Absent on a rest day is left alone — unless a shift was swapped onto it, which makes it a working day', () => {
    rows = [row(WEDNESDAY, true)];
    arm('sick');
    assert.equal(byId.get('bulkApplyBtn').disabled, true, 'a plain rest day: Absent has nothing to act on');
    apply();
    assert.equal(rows[0].dataset.type, undefined, 'the plain rest day is left alone');

    rows = [row(WEDNESDAY, true)];
    _dateMap = swappedIn();
    resetBulkPills();
    arm('sick');
    assert.equal(byId.get('bulkApplyBtn').disabled, false, 'the swapped-in shift is work: Apply can act');
    apply();
    assert.equal(rows[0].dataset.type, 'sick', 'the absence is staged over the swapped-in shift');
});

test('"Working days" ticks a rest day holding a swapped-in shift, and not a plain one', () => {
    const click = () => { for (const fn of byId.get('bulkSelWorking')._on.click) fn({}); };
    rows = [row(SUNDAY, false), row(TUESDAY, false), row(WEDNESDAY, false)];
    click();
    assert.deepEqual(rows.map(r => r._cb.checked), [false, true, false], 'the base roster alone: Tuesday only');
    rows = [row(SUNDAY, false), row(TUESDAY, false), row(WEDNESDAY, false)];
    _dateMap = swappedIn();
    click();
    assert.deepEqual(rows.map(r => r._cb.checked), [false, true, true], 'the swapped-in Wednesday is a working day');
});

// ── THE TICK BUTTONS ONLY TICK DAYS (records audit B2, 16 Dec 2026) ─────────────────────────────────────────
// A change staged by hand on an empty day (no saved record) was DEACTIVATED by Mon–Fri or Working days when the
// day fell outside the run: a Saturday's RDW thrown away, said by nothing but the Unsaved count. It is now kept
// staged and ticked, as an edited saved row always was; a plain ticked day is still unticked.
const pressTicks = (/** @type {string} */ id) => { for (const fn of byId.get(id)._on.click) fn({}); };
for (const [id, label, offDay] of /** @type {const} */ ([
    ['bulkSelMonFri', 'Mon–Fri', SATURDAY], ['bulkSelWorking', 'Working days', WEDNESDAY]])) {
    test(`"${label}" keeps a change staged by hand on a day it leaves out, and unticks a plain one`, () => {
        rows = [row(TUESDAY, false), row(offDay, true), row(SUNDAY, true)];
        const staged = rows[1], plain = rows[2];
        staged.dataset.type = 'rdw'; staged.classList.add('active');
        pressTicks(id);
        assert.equal(staged.dataset.type, 'rdw', 'the hand-staged RDW was un-staged by a button that only ticks days');
        assert.equal(staged._cb.checked, true, 'and its box stays ticked while the collector still saves it');
        assert.equal(plain._cb.checked, false, 'a plain ticked day out of the run is unticked');
        assert.equal(rows[0]._cb.checked, true, 'the run itself is ticked');
        assert.equal(calls.changed, 0, 'ticking stages nothing, so the week is not marked changed');
    });
}

test('an untouched saved row out of the run is only unticked — its record stays, and it no longer looks selected', () => {
    rows = [row(TUESDAY, false), row(SATURDAY, true)];
    const saved = rows[1];
    saved.dataset.existingId = 'm_sat'; saved.dataset.type = 'annual_leave';
    saved.classList.add('prefilled-existing'); saved.classList.add('selected');
    pressTicks('bulkSelMonFri');
    assert.equal(saved._cb.checked, false);
    assert.equal(saved.classList.contains('selected'), false, 'an unticked row still drawn as selected');
    assert.equal(saved.dataset.type, 'annual_leave', 'deactivating would stage a DELETE of the saved record');
});

// The bulk bar may not accept the rest-day warning for a row (owner, 30 Nov 2026; .claude/rules/admin.md): Apply
// takes back any acceptance the row held, so Save refuses the day until it is accepted on the row itself.
// (records audit M28: only e2e/admin-rest-day-swap.spec.js held this.)
test('Apply takes back a row\'s acceptance of the rest-day warning', () => {
    rows = [row(TUESDAY, true)];
    rows[0].dataset.alSwap = '1';
    arm('annual_leave');
    apply();
    assert.equal(rows[0].dataset.type, 'annual_leave', 'premise: the leave was staged');
    assert.equal(rows[0].dataset.alSwap, undefined, 'the bulk bar accepted the warning for the row');
});

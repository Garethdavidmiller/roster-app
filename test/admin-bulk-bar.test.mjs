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
        removeAttribute(k) { delete el._attrs[k]; },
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

/** A `.day-row` for `date`, with its tick box, its time boxes and the type pills the grid draws. @param {string} date @param {boolean} ticked */
function row(date, ticked) {
    const r = makeEl();
    r.className = 'day-row';
    r.dataset.date = date;
    const cb = makeEl({ closest: () => r });
    cb.checked = ticked;
    const pills = PILL_TYPES.map(t => { const p = makeEl(); p.dataset.type = t; return p; });
    r._start = makeEl(); r._end = makeEl();
    r.querySelector = sel => ({ '.day-cb': cb, '.day-start': r._start, '.day-end': r._end })[sel] ?? null;
    r.querySelectorAll = sel => sel === '.type-pill-btn' ? pills : [];
    r._cb = cb;
    return r;
}

const { initBulkBar, updateBulkSelCount, resetBulkPills, bulkWorkOnScreen } = await import('../admin-bulk-bar.js');
const { teamMembers, getBaseShift, isWorkedShift } = await import('../roster-data.js');
const { PILL_TYPES } = await import('../admin-shift-types.js');

const MEMBER = teamMembers.find(m => m.name === 'G. Miller');
const SATURDAY = '2027-01-09', SUNDAY = '2027-01-10', TUESDAY = '2027-01-12', WEDNESDAY = '2027-01-13';
/** The member's saved changes by date, as `buildMemberDateMap` answers them: none, unless a test puts one. */
let _dateMap = new Map();
/** @type {any[]} */ let rows = [];
const calls = { changed: 0, recount: 0 };
// The bar looks its controls and the grid up once, as it wires: they exist first, as on the page, and stay.
const grid = put('weekGrid');
grid.querySelectorAll = sel => sel === '.day-row' ? rows : sel === '.day-cb:checked' ? rows.filter(r => r._cb.checked).map(r => r._cb) : [];
grid.querySelector = sel => grid.querySelectorAll(sel)[0] ?? null;
for (const id of ['bulkTypePills', 'bulkApplyBtn', 'bulkTimeGroup', 'bulkStart', 'bulkEnd', 'bulkSelWorking', 'bulkSelMonFri', 'bulkSelAll']) put(id);
initBulkBar({
    // Answered for the member on screen alone, so a bar asking about anybody else finds no saved changes.
    memberDateMap: name => (name === byId.get('fieldMember').value ? _dateMap : new Map()),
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
    assert.equal(said.textContent, '1 day set below, not saved yet.\nSunday skipped (not a contracted day).');
    assert.match(said.className, /\bnote\b/, 'nothing is saved, so never the green tick');
    // …and Apply steps back, leaving Save changes the one act; retyping a time, or any change to the bar, lights it again.
    assert.equal(byId.get('bulkApplyBtn').disabled, true);
    updateBulkSelCount();
    assert.equal(byId.get('bulkApplyBtn').disabled, false);
    assert.equal(said.textContent, '');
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
// takes back any acceptance the row held, so Save refuses the week until it is accepted on the row itself.
// (records audit M28: only e2e/admin-rest-day-swap.spec.js held this.)
test('Apply takes back a row\'s acceptance of the rest-day warning', () => {
    rows = [row(TUESDAY, true)];
    rows[0].dataset.alSwap = '1';
    arm('annual_leave');
    apply();
    assert.equal(rows[0].dataset.type, 'annual_leave', 'premise: the leave was staged');
    assert.equal(rows[0].dataset.alSwap, undefined, 'the bulk bar accepted the warning for the row');
});

// ── WHAT THE BAR DOES WITH ITS OWN CHOICES (24 Dec 2026) ──────────────────────────────────────────────────
// The fake row had no time boxes and the page no Select all, so neither could be seen here; nor could the three
// reasons Absent passes a day over, or whether the bar holds anything a background redraw would throw away.
test('the times typed on the bar go into every row it applies a timed type to, and never with a type that has none', () => {
    rows = [row(TUESDAY, true), row(WEDNESDAY, true)];
    arm('rdw');
    byId.get('bulkStart').value = '07:00'; byId.get('bulkEnd').value = '15:00';   // typed once the pill has shown the boxes
    rows[0].dataset.timesFromBase = '1';   // a Shift picked on the row first filled in the usual hours
    apply();
    assert.deepEqual(rows.map(r => [r.dataset.type, r._start.value, r._end.value]), [['rdw', '07:00', '15:00'], ['rdw', '07:00', '15:00']]);
    // …and they are TYPED times now: left marked as the usual hours, picking Other on the row dropped them unsaid (27 Dec 2026).
    assert.equal(rows[0].dataset.timesFromBase, undefined);
    rows = [row(TUESDAY, true)];
    arm('annual_leave');
    byId.get('bulkStart').value = '07:00'; byId.get('bulkEnd').value = '15:00';
    apply();
    assert.deepEqual([rows[0].dataset.type, rows[0]._start.value, rows[0]._end.value], ['annual_leave', '', '']);
});

// 25:00 typed on the bar went onto every ticked day, and Save then refused each in turn (Admin audit, 27 Dec 2026).
test('half a time, or none there is, holds Apply and says why; both blank is each day\'s own to fill in', () => {
    rows = [row(TUESDAY, true)];
    arm('rdw');
    const say = (/** @type {string} */ s, /** @type {string} */ e) => {
        byId.get('bulkStart').value = s; byId.get('bulkEnd').value = e;
        updateBulkSelCount();
        return [byId.get('bulkApplyBtn').disabled, byId.get('bulkApplyHint').textContent];
    };
    const held = [true, 'Finish both times (00:00 to 23:59), or leave both blank and fill in each day below'];
    for (const [s, e] of [['25:00', '15:00'], ['07:00', ''], ['', '15:00'], ['07', '15:00']]) assert.deepEqual(say(s, e), held, `${s}–${e}`);
    assert.deepEqual(say('07:00', '15:00'), [false, '']);
    assert.deepEqual(say('', ''), [false, '']);
    arm('annual_leave');
    assert.deepEqual(say('25:00', ''), [false, ''], 'a type with no times asks for none');
});

test('the label names the type armed, and a second press of its pill disarms the bar', () => {
    const pill = arm('sick');
    assert.equal(byId.get('bulkApplyLabel').textContent, 'Apply “Absent” to ticked days');
    for (const fn of byId.get('bulkTypePills')._on.click) fn({ target: { closest: () => pill } });
    assert.equal(byId.get('bulkApplyLabel').textContent, 'Apply to ticked days');
    apply();
    assert.equal(rows.some(r => r.dataset.type), false, 'a disarmed bar staged a day');
});

test('"Select all" ticks every day, the Sunday too, and stages nothing', () => {
    rows = [row(SUNDAY, false), row(TUESDAY, false), row(WEDNESDAY, false)];
    pressTicks('bulkSelAll');
    assert.deepEqual(rows.map(r => [r._cb.checked, r.classList.contains('selected')]), [[true, true], [true, true], [true, true]]);
    assert.deepEqual([rows.some(r => r.dataset.type), calls.changed], [false, 0]);
    assert.equal(byId.get('bulkSelCount').textContent, '3 days selected');
});

test('Absent names each day it passes over for what it is: before the start, a rest day, one set as rest, Christmas', () => {
    // An INVENTED member on the Mon–Fri line who starts on Monday 21 December 2026.
    const starter = { name: 'S. Starter', role: 'CEA', rosterType: 'fixed', currentWeek: 1, startDate: new Date(2026, 11, 21) };
    teamMembers.push(starter);
    try {
        byId.get('fieldMember').value = starter.name;
        const FRI_BEFORE = '2026-12-18', MON = '2026-12-21', TUE = '2026-12-22', XMAS = '2026-12-25', SAT = '2027-01-02';
        _dateMap = new Map([[TUE, { id: 'c', memberName: starter.name, date: TUE, type: 'correction', value: 'RD' }]]);
        rows = [FRI_BEFORE, MON, TUE, XMAS, SAT].map(d => row(d, true));
        arm('sick');
        apply();
        assert.deepEqual(rows.map(r => r.dataset.type), [undefined, 'sick', undefined, undefined, undefined], 'only the worked Monday is staged');
        assert.equal(byId.get('bulkFeedback').textContent, '1 day set below, not saved yet.\n2 January 2027 skipped: a rest day on the base roster, so nothing is recorded.\n'
            + '22 December 2026 skipped: set as a rest day by a saved change, so nothing is recorded.\n'
            + '25 December 2026 skipped: the station is closed, so nothing is recorded.\n'
            + '18 December 2026 skipped: before their start date, so nothing is recorded.');
        // Before the start date no type is recorded at all, a shift included.
        rows = [row(FRI_BEFORE, true)];
        arm('shift');
        assert.equal(byId.get('bulkApplyHint').textContent, 'Nothing is recorded before their start date — tick a later day');
        apply();
        assert.equal(rows[0].dataset.type, undefined);
    } finally { teamMembers.splice(teamMembers.indexOf(starter), 1); }
});

test('the bar says it holds work for a ticked day, an armed type or a typed time — and for nothing else', () => {
    rows = [row(TUESDAY, false)];
    assert.equal(bulkWorkOnScreen(), false, 'a clean bar');
    rows = [row(TUESDAY, true)];
    assert.equal(bulkWorkOnScreen(), true, 'a day ticked');
    rows = [row(TUESDAY, false)];
    arm('sick');
    assert.equal(bulkWorkOnScreen(), true, 'a type armed');
    resetBulkPills();
    for (const id of ['bulkStart', 'bulkEnd']) {
        byId.get(id).value = '07:00';
        assert.equal(bulkWorkOnScreen(), true, `a time typed (${id})`);
        // …OVER A WEEK THAT IS DRAWN. With no days on screen (a name just chosen, its records still being read) it holds
        // nothing: the read that lands asks this before it draws, and the week sat on "Loading…" for ever.
        const drawn = rows; rows = [];
        assert.equal(bulkWorkOnScreen(), false, 'the bar kept the week it was waiting for off the screen');
        rows = drawn;
        byId.get(id).value = '';
    }
    assert.equal(bulkWorkOnScreen(), false);
});

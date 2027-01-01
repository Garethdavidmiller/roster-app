// @ts-check
// @lane unit
/**
 * admin-week-collect.test.mjs — what Change a Shift's Save would WRITE, read off the REAL rows (test audit, 22 Dec 2026).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-week-collect.test.mjs
 *
 * The Other day's grammar — `FLAVOUR[" RDW"][" HH:MM-HH:MM"]` — decides how the day is PAID (`resolveOtherPay`), and
 * its writer `composeOtherValue` is tested on its own (override-utils.test.mjs). Nothing drove the WIRING: deleting
 * any of the four lines that hand the composer the row's RDW tick, its base rest day and its two time boxes, or the
 * line that names a day whose kind was never chosen, left every Node suite green, and no browser spec saves an Other
 * day — a Training day on a rest day written as a bare `TRG` and paid as an ordinary day. So the week is drawn by the
 * real editor (`buildWeekGridInto`) in a real DOM (fake-dom.mjs), the row's own controls are pressed, and the real
 * collector answers; `executeSave` writes its `toSave` field for field (admin-overrides.test.mjs holds that half).
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';

const NAME = 'Q. Collectexample';
const { document, window } = domFrom(`<select id="fieldMember"><option value="${NAME}" selected>${NAME}</option></select>
    <div id="weekGrid"></div><button id="saveBtn"></button>`);
installDom(document, window);

// The staged load (it imports Firebase from a CDN): the member is read, nothing more is asked of it here.
mock.module('../admin-override-store.js', {
    namedExports: { hasOverrideAuthorityFor: () => true, loadFailedFor: () => false, loadOverrides: () => {}, getAllOverrides: () => [], withManualDuplicates: (/** @type {string[]} */ ids) => ids },
});

const { teamMembers, getBaseShift } = await import('../roster-data.js');
// An INVENTED colleague on the Mon–Fri fixed line: weekdays worked, the weekend rest (premise below).
serveInventedRows(teamMembers, [inventedRow({ name: NAME, rosterType: 'fixed' })]);
const { isRestShift } = await import('../override-utils.js');
const { parseISODate } = await import('../date-format.js');
const { initWeekEditor, buildWeekGridInto, updateSaveBtn } = await import('../admin-week-editor.js');
const { collectWeekRows, REST_DAY_WAITING } = await import('../admin-week-collect.js');
const { warnRestDay } = await import('../admin-week-row-state.js');

/** How often the row said the week changed: the page takes the over-allowance question down on it (`markChanged`). */
let changed = 0;
initWeekEditor({ canPickMember: true, markChanged: () => { changed++; }, memberDateMap: () => new Map() });

// Sun 6 – Sat 12 Sep 2026: an ordinary week, no bank holiday.
const WORK = '2026-09-08', REST = '2026-09-12';

/** The week drawn afresh, as the page draws it. */
function week() {
    const grid = /** @type {HTMLElement} */ (document.getElementById('weekGrid'));
    grid.innerHTML = '';
    buildWeekGridInto(grid, WORK);
    return grid;
}
/** @param {HTMLElement} grid @param {string} iso */
const rowFor = (grid, iso) => /** @type {HTMLElement} */ (grid.querySelector(`.day-row[data-date="${iso}"]`));
/** Press one of a row's own controls. @param {HTMLElement} row @param {string} sel */
function press(row, sel) {
    const el = /** @type {HTMLElement|null} */ (row.querySelector(sel));
    assert.ok(el, `premise: the row has ${sel}`);
    el.dispatchEvent(new window.Event('click', { bubbles: true }));
}
/** Stage an Other day of `flavour` on `iso`, as a manager does: the Other pill, then the kind. */
function stageOther(/** @type {HTMLElement} */ grid, /** @type {string} */ iso, /** @type {string|null} */ flavour) {
    const row = rowFor(grid, iso);
    press(row, '.type-pill-btn[data-type="other"]');
    if (flavour) press(row, `.other-flavour-btn[data-flavour="${flavour}"]`);
    return row;
}
/** What Save would write for the grid as it stands. @param {HTMLElement} grid */
const collect = (grid) => collectWeekRows({ rows: grid.querySelectorAll('.day-row'), memberName: NAME, formatDate: (/** @type {string} */ iso) => `day ${iso}` });

test('premise: the week is drawn by the real editor — seven rows, a worked Tuesday and a rest Saturday', () => {
    const member = teamMembers.find(m => m.name === NAME);
    assert.ok(member);
    assert.ok(!isRestShift(getBaseShift(member, parseISODate(WORK))), 'Tue 8 Sep is worked on the fixed line');
    assert.ok(isRestShift(getBaseShift(member, parseISODate(REST))), 'Sat 12 Sep is a rest day on it');
    const grid = week();
    assert.equal(grid.querySelectorAll('.day-row').length, 7);
    assert.deepEqual(collect(grid), { toSave: [], toDelete: [], errors: [], refused: [], swapAnswers: new Map() }, 'an untouched week writes nothing');
});

describe('an Other day staged on the row is written in the grammar that pays it', () => {
    test('on a WORKING day with nothing ticked: the bare kind — paid as the rostered shift', () => {
        const grid = week();
        stageOther(grid, WORK, 'TRG');
        const { toSave, errors } = collect(grid);
        assert.deepEqual(errors, []);
        assert.deepEqual(toSave, [{ memberName: NAME, date: WORK, type: 'other', value: 'TRG' }]);
    });
    test('on a REST day the RDW marker is FORCED — the row never offers the tick as a choice there', () => {
        const grid = week();
        const row = stageOther(grid, REST, 'TRG');
        assert.equal(row.dataset.baseIsRd, '1', 'premise: the editor marks the row as a base rest day');
        // The tick is drawn ticked and off; with it unticked by hand the base rest day must STILL force the marker.
        const tick = /** @type {HTMLInputElement} */ (row.querySelector('.other-rdw-cb'));
        assert.ok(tick.hasAttribute('checked') && tick.hasAttribute('disabled'), 'premise: drawn ticked, and off');
        tick.checked = false;
        assert.deepEqual(collect(grid).toSave, [{ memberName: NAME, date: REST, type: 'other', value: 'TRG RDW' }],
            'written as a bare TRG, a Training day on a rest day is paid as an ordinary day');
    });
    test('on a working day with "Pay as Rest Day Working" ticked: the RDW marker is written', () => {
        const grid = week();
        const row = stageOther(grid, WORK, 'MEET');
        const tick = /** @type {HTMLInputElement} */ (row.querySelector('.other-rdw-cb'));
        assert.ok(!tick.checked && !tick.hasAttribute('disabled'), 'premise: on a working day the tick starts off, and is the manager\'s to make');
        tick.checked = true;
        tick.dispatchEvent(new window.Event('change', { bubbles: true }));
        assert.deepEqual(collect(grid).toSave, [{ memberName: NAME, date: WORK, type: 'other', value: 'MEET RDW' }]);
    });
    test('ticked on a WORKED day it is allowed, and says so in one line; a rest day never warns (owner, Jul 2026: ask before changing it)', () => {
        // The owner's decision: the manager may know the roster is wrong, so the tick is never refused there, but the row
        // says in words that a rostered shift is being paid as Rest Day Working.
        const grid = week(), row = stageOther(grid, WORK, 'TRG');
        const warning = (/** @type {HTMLElement} */ r) => /** @type {HTMLElement} */ (r.querySelector('.other-rdw-warn'));
        const tick = /** @type {HTMLInputElement} */ (row.querySelector('.other-rdw-cb'));
        const set = (/** @type {boolean} */ on) => { tick.checked = on; tick.dispatchEvent(new window.Event('change', { bubbles: true })); };
        assert.equal(warning(row).hidden, true, 'premise: nothing ticked, nothing to warn about');
        set(true);
        assert.equal(warning(row).hidden, false, 'a rostered shift is about to be paid as RDW, and the row does not say so');
        assert.match(String(warning(row).textContent), /^Originally rostered \S.* this day — RDW pays it as Rest Day Working instead$/);
        assert.deepEqual(collect(grid).errors, [], 'the owner allows it: the save never refuses it');
        set(false);
        assert.equal(warning(row).hidden, true);
        assert.equal(warning(stageOther(grid, REST, 'TRG')).hidden, true, 'on a rest day the tick is the normal state');
    });
    test('the row\'s own times are written after the kind, and after the marker', () => {
        const grid = week();
        for (const [iso, flavour] of /** @type {const} */ ([[WORK, 'ASSESS'], [REST, 'UNION']])) {
            const row = stageOther(grid, iso, flavour);
            /** @type {HTMLInputElement} */ (row.querySelector('.day-start')).value = '09:00';
            /** @type {HTMLInputElement} */ (row.querySelector('.day-end')).value = '17:00';
        }
        assert.deepEqual(collect(grid).toSave.map(w => `${w.date} ${w.type} ${w.value}`),
            [`${WORK} other ASSESS 09:00-17:00`, `${REST} other UNION RDW 09:00-17:00`]);
    });
    test('Spare under the Other pill is its own type — no marker and no times, even on a rest day', () => {
        const grid = week();
        const row = stageOther(grid, REST, 'SPARE');
        /** @type {HTMLInputElement} */ (row.querySelector('.day-start')).value = '09:00';
        /** @type {HTMLInputElement} */ (row.querySelector('.day-end')).value = '17:00';
        assert.deepEqual(collect(grid).toSave, [{ memberName: NAME, date: REST, type: 'spare_shift', value: 'SPARE' }]);
    });
});

// LEAVE ON A REST DAY IS WRITTEN AS COUNTING ONLY WHERE THE MANAGER SAID SO (test audit, 22 Dec 2026). `swapped` tells the
// save to record the day as one that uses a leave day (al-swapped-days.js). Both lines that read the row's answer could
// take ANY annual-leave row for an accepted one — every ordinary day of leave written as a swapped rest day — and every
// Node suite stayed green: the answer was tested on the helper, and on the save, never on the row that carries it.
describe('annual leave on the row: `swapped` is written only for a rest day the manager accepted', () => {
    const al = (/** @type {HTMLElement} */ grid, /** @type {string} */ iso) => { const row = rowFor(grid, iso); press(row, '.type-pill-btn[data-type="annual_leave"]'); return row; };
    test('on a working day: plain leave — no `swapped`, and no answer recorded', () => {
        const grid = week();
        const row = al(grid, WORK);
        assert.notEqual(row.dataset.alSwapAsk, '1', 'premise: a working day asks nothing');
        assert.deepEqual(collect(grid), { toSave: [{ memberName: NAME, date: WORK, type: 'annual_leave', value: 'AL' }], toDelete: [], errors: [], refused: [], swapAnswers: new Map() });
    });
    test('on a rest day: refused by name until accepted; accepted, it is written as counting', () => {
        const grid = week();
        const row = al(grid, REST);
        assert.equal(row.dataset.alSwapAsk, '1', 'premise: the editor asks on a base rest day');
        const unanswered = collect(grid);
        assert.deepEqual(unanswered.toSave, [], 'unanswered, the day is not written');
        assert.equal(unanswered.errors.length, 1);
        assert.match(unanswered.errors[0], new RegExp(`day ${REST}`), 'and the refusal names it');
        assert.deepEqual(unanswered.refused, [{ date: REST, why: REST_DAY_WAITING, waits: true }], 'as data: waiting for its answer, not a mistake');
        assert.ok(row.classList.contains('row-error'));
        press(row, '.al-swap-btn[data-swap="yes"]');
        assert.equal(row.dataset.alSwap, 'yes', 'premise: the row\'s own button records the answer');
        assert.deepEqual(collect(grid), { toSave: [{ memberName: NAME, date: REST, type: 'annual_leave', value: 'AL', swapped: true }], toDelete: [], errors: [], refused: [],
            swapAnswers: new Map([[REST, true]]) });
    });
    test('a day found to be a rest day only since it was drawn has its warning, and its button, put up', () => {
        const row = al(week(), WORK), box = /** @type {HTMLElement} */ (row.querySelector('.col-al-swap'));
        assert.equal(box.hidden, true, 'premise: a working day asks nothing');
        warnRestDay(row);
        assert.deepEqual([box.hidden, row.dataset.alSwapAsk], [false, '1']);
        // …and the line beside Save puts it up, which names it: drawn over Rest Day Working that has since gone, the row asked nothing.
        const rested = al(week(), REST), asks = /** @type {HTMLElement} */ (rested.querySelector('.col-al-swap'));
        rested.dataset.alSwapAsk = ''; asks.hidden = true;
        updateSaveBtn();
        assert.equal(asks.hidden, false);
    });
    test('an answer left on a row that is no longer leave is not carried into another kind of day', () => {
        const grid = week();
        const row = al(grid, REST);
        press(row, '.al-swap-btn[data-swap="yes"]');
        row.dataset.type = 'rdw';   // the type changed under a stale answer, as a restore or a second tab's draft can leave it
        /** @type {HTMLInputElement} */ (row.querySelector('.day-start')).value = '09:00';
        /** @type {HTMLInputElement} */ (row.querySelector('.day-end')).value = '17:00';
        // With its times in: without them the row is refused, and "nothing carried" was asked of an empty list.
        assert.deepEqual(collect(grid), { toSave: [{ memberName: NAME, date: REST, type: 'rdw', value: '09:00-17:00' }], toDelete: [], errors: [], refused: [], swapAnswers: new Map() });
    });
});

describe('an Other day that cannot be written is REFUSED BY NAME — never dropped from the save in silence', () => {
    test('the Other pill with no kind chosen: the day is named, marked, and nothing is written for it', () => {
        const grid = week();
        const row = stageOther(grid, WORK, null);
        assert.equal(row.dataset.type, 'other', 'premise: the row is staged as an Other day');
        assert.equal(row.querySelector('.other-flavour-btn.active'), null, 'premise: and no kind is chosen — no silent Training default');
        const { toSave, errors } = collect(grid);
        assert.deepEqual(toSave, []);
        assert.equal(errors.length, 1, 'the row vanished from the save with nothing said');
        assert.match(errors[0], new RegExp(`^day ${WORK}: choose the type of Other day \\(`));
        assert.ok(row.classList.contains('row-error'), 'the refused row is marked');
        for (const box of row.querySelectorAll('.day-start, .day-end')) /** @type {HTMLInputElement} */ (box).value = box.matches('.day-start') ? '09:00' : '17:00';
        assert.equal(collect(grid).refused[0].unfinished, true, 'its times in, it is still only waiting for its kind');
    });
    test('half a time, or a clock that is not one: the composer\'s refusal reaches the manager with the day\'s name', () => {
        const grid = week();
        const row = stageOther(grid, WORK, 'TRG');
        /** @type {HTMLInputElement} */ (row.querySelector('.day-start')).value = '09:00';
        const half = collect(grid);
        assert.deepEqual(half.toSave, [], 'a half-filled pair is not written as a day with no times');
        assert.deepEqual(half.errors, [`day ${WORK}: fill in both times, or leave both blank to use the default hours`]);
        assert.deepEqual(half.refused, [{ date: WORK, why: 'fill in both times, or leave both blank to use the default hours', unfinished: true }]);
        assert.ok(row.classList.contains('row-error'));
        /** @type {HTMLInputElement} */ (row.querySelector('.day-end')).value = '09:00';
        assert.deepEqual(collect(grid).errors, [`day ${WORK}: start and end times are the same`]);
    });
});

// ── THE SUNDAY ROW, AS THE REAL GRID DRAWS IT (layers 1 and 6 of the Sunday rule, CLAUDE.md) ─────────────────────────
// Layer 1's rule (admin-day-pills.test.mjs) and layer 6's answers (override-utils.test.mjs) are run on rows built by
// hand. Neither sees the grid CALLING layer 1: with `restrictDayPills(row, …)` out of `buildWeekGridInto`, every Node
// suite stayed green and the Sunday row offered AL, Absent and Shift. Both layers are shown here on ONE row.
describe('the Sunday row of the week the editor draws', () => {
    const SUN = '2026-09-06';
    const pill = (/** @type {HTMLElement} */ row, /** @type {string} */ type) => /** @type {HTMLElement} */ (row.querySelector(`.type-pill-btn[data-type="${type}"]`));
    test('premise: it is a Sunday, and it is in the week drawn', () => {
        assert.equal(parseISODate(SUN).getDay(), 0);
        assert.ok(rowFor(week(), SUN));
    });
    test('LAYER 1, wired: AL, Absent and Shift are off; RDW is not; under Other only Spare is left', () => {
        const row = rowFor(week(), SUN);
        for (const type of ['annual_leave', 'sick', 'shift']) {
            assert.ok(pill(row, type), `premise: the row has a ${type} pill`);
            assert.ok(pill(row, type).hasAttribute('disabled'), `${type} is offered on a Sunday`);
        }
        assert.ok(pill(row, 'rdw') && !pill(row, 'rdw').hasAttribute('disabled'), 'a worked Sunday is RDW: its pill stays');
        const flavours = [...row.querySelectorAll('.other-flavour-btn')].map(b => [/** @type {HTMLElement} */ (b).dataset.flavour, b.hasAttribute('disabled')]);
        assert.ok(flavours.length > 1, 'premise: the row has its Other chips');
        assert.deepEqual(flavours.filter(([, isOff]) => !isOff).map(([f]) => f), ['SPARE']);
        // CONTROL: the same pills on the Tuesday are live, so "off" above is the Sunday's.
        const tue = rowFor(week(), WORK);
        for (const type of ['annual_leave', 'sick', 'shift']) assert.ok(!pill(tue, type).hasAttribute('disabled'), `${type} is off on a Tuesday too`);
    });
    test('a Spare turn, the one Other choice a Sunday keeps, is collected as Spare', () => {
        const grid = week();
        stageOther(grid, SUN, 'SPARE');
        const { toSave, errors } = collect(grid);
        assert.deepEqual(errors, []);
        assert.deepEqual(toSave.map(e => [e.date, e.type, e.value]), [[SUN, 'spare_shift', 'SPARE']]);
    });
    test('LAYER 6, on the same row: a forbidden type that reaches it anyway is refused by name and never collected', () => {
        for (const [type, line] of [['annual_leave', `day ${SUN}: annual leave cannot be recorded on a Sunday`],
            ['sick', `day ${SUN}: absence cannot be recorded on a Sunday`]]) {
            const grid = week();
            const row = rowFor(grid, SUN);
            row.dataset.type = type;   // as a restored draft or a future control would leave it; the pill itself is off
            const { toSave, errors, refused } = collect(grid);
            assert.deepEqual(errors, [line]);
            assert.deepEqual(refused, [{ date: SUN, why: line.replace(/^.*?: /, '') }], 'never said as only not finished yet');
            assert.deepEqual(toSave, []);
            assert.ok(row.classList.contains('row-error'));
        }
    });
});

// "Save anyway" writes the week as it was collected, so letting go of a day must say the week changed: the page takes that
// question down on it, or the day just let go of is written.
test('a staged day unticked, or its leave day no longer accepted, says the week changed', () => {
    const work = rowFor(week(), WORK), box = /** @type {HTMLInputElement} */ (work.querySelector('.day-cb'));
    press(work, '.type-pill-btn[data-type="annual_leave"]');
    assert.equal(box.checked, true, 'premise: the pill ticked the day');
    changed = 0;
    box.checked = false;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.deepEqual([changed, work.dataset.type || ''], [1, ''], 'unticked');
    const rest = rowFor(week(), REST);
    press(rest, '.type-pill-btn[data-type="annual_leave"]');
    press(rest, '.al-swap-btn');
    changed = 0;
    press(rest, '.al-swap-btn');
    assert.deepEqual([changed, rest.dataset.alSwap], [1, undefined], 'no longer accepted');
});

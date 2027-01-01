// @lane unit
// @ts-check
/**
 * roster-entry-control.test.mjs — typing a value into an unreadable roster cell, in a real DOM.
 *
 * WHY A FILE OF ITS OWN. The entry control is how an admin answers a cell no parser could read, and what it
 * commits is written onto a colleague's calendar. `operations-roster-upload.test.mjs` proves the value it
 * commits passes the parsed path's guards; a mutation audit (Dec 2026) found the CONTROL around that value
 * almost unguarded — 60% of its mutants survived or were never run. Which pill is drawn as chosen, whether the
 * RDW tick is locked on a rest day, what the hint under the boxes promises, which button the focus returns to
 * after a redraw, where the editor opens: each could be flipped with every unit test green. A pill drawn
 * "on" for a type the draft does not hold, or a hint that says "will be saved" over a value Save drops, is an
 * admin told one thing while the calendar gets another.
 *
 * So these tests draw the row with the review's own markup (`reviewRow`, roster-review-rows.js) into
 * test/fake-dom.mjs's real parser, press its controls through the module's own exports, and read what is on
 * screen and what the cell state will write. No async `describe`, so `scripts/mutate.mjs` can run one test.
 * Names are invented: nothing here looks a member up.
 *
 * Run with: node scripts/run-tests.mjs test/roster-entry-control.test.mjs
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';
import { entryControlHtml, entryClick, commitEntry, redrawEntry, toggleEntry, paintUnreadableRow,
    entryLeftAsRest, unreadableTag } from '../roster-entry-control.js';
import { reviewRow } from '../roster-review-rows.js';
import { collectRosterWrites, toggleEntryOpen, pickReading } from '../roster-review-states.js';
import { escapeHtml } from '../html-utils.js';
import { PILL_TYPES, TYPES } from '../admin-shift-types.js';
import { OTHER_FLAVOURS } from '../override-utils.js';

const NAME = 'Pat Example';
const TUE = '2026-06-16';          // a Tuesday
const SUN = '2026-06-21';          // a Sunday
const XMAS = '2026-12-25';         // Christmas Day 2026, a Friday
const KEY = `${NAME}|${TUE}`;
const WORKED = '06:20-13:45';

/** An UNREADABLE cell state, as `computeCellStates` makes one. @param {Record<string, any>} [o] */
const cell = (o = {}) => /** @type {any} */ ({ state: 'UNREADABLE', parsedShift: 'UNKNOWN|SEE CEM', baseShift: WORKED, date: TUE,
    christmas: false, savedId: null, savedValue: null, otherRecordIds: [], options: null, chosen: null, entered: null,
    draft: { type: null, from: '', to: '', open: true }, ...o });
/** What Save writes for this one cell. @param {any} s @param {string} [key] */
const writes = (s, key = KEY) => collectRosterWrites(new Map([[key, s]])).map(w => [w.date, w.value, !!w.swapped]);

/** The control's markup, parsed, for reading. @param {any} s @param {string} [date] */
function control(s, date = s.date) {
    const { document } = domFrom(entryControlHtml(`${NAME}|${date}`, s, date));
    return document;
}
/** @param {Document} d */
const pillStates = d => Object.fromEntries([...d.querySelectorAll('.roster-entry-pill')].map(b =>
    [/** @type {HTMLElement} */ (b).dataset.entryType, { on: b.classList.contains('is-on'), pressed: b.getAttribute('aria-pressed'), off: b.hasAttribute('disabled') }]));
const hintOf = (/** @type {Document} */ d) => d.querySelector('.roster-entry-hint')?.textContent ?? null;

// ── 1. WHAT THE CONTROL DRAWS ────────────────────────────────────────────────────────────────────────────────
describe('the pills: one per type, the chosen one on, the forbidden ones off', () => {
    test('every pill type is drawn, in order, with its label; none on before a type is chosen, and no hint', () => {
        const d = control(cell());
        assert.deepEqual([...d.querySelectorAll('.roster-entry-pill')].map(b => b.textContent), PILL_TYPES.map(t => TYPES[t].pill));
        assert.ok(Object.values(pillStates(d)).every(p => !p.on && p.pressed === 'false' && !p.off));
        assert.equal(hintOf(d), null, 'a hint under a control with nothing chosen');
        assert.equal(d.querySelector('.roster-entry-times'), null);
        assert.equal(d.querySelector('.roster-entry-other'), null);
        assert.equal(d.querySelector('.roster-entry-sunday'), null, 'the Sunday note on a Tuesday');
    });

    for (const t of PILL_TYPES) {
        test(`${t} chosen: that pill alone is on and pressed`, () => {
            const p = pillStates(control(cell({ draft: { type: t, from: '', to: '', open: true } })));
            for (const [k, v] of Object.entries(p)) {
                assert.equal(v.on, k === t, `${k} drawn ${v.on ? 'on' : 'off'}`);
                assert.equal(v.pressed, String(k === t));
            }
        });
    }

    test('time boxes for Shift, RDW and Other; none for leave, absence or a rest day', () => {
        for (const t of PILL_TYPES) {
            const d = control(cell({ draft: { type: t, from: '05:55', to: '', open: true } }));
            const boxes = [...d.querySelectorAll('.roster-entry-time')];
            assert.equal(boxes.length, ['shift', 'rdw', 'other'].includes(t) ? 2 : 0, t);
            if (boxes.length) {
                assert.deepEqual(boxes.map(b => /** @type {HTMLElement} */ (b).dataset.part), ['from', 'to']);
                assert.equal(/** @type {HTMLInputElement} */ (boxes[0]).getAttribute('value'), '05:55', 'the draft’s time was not put back in its box');
                assert.equal(boxes[0].getAttribute('data-key'), KEY);
            }
        }
    });

    test('a time box holds what was typed as text, never as markup', () => {
        const d = control(cell({ draft: { type: 'shift', from: '"><b>x', to: '', open: true } }));
        assert.equal(d.querySelector('b'), null);
        assert.equal(d.querySelector('.roster-entry-time')?.getAttribute('value'), '"><b>x');
    });

    test('on a Sunday every type but RDW and a rest day is off, and the note names what is left', () => {
        const d = control(cell({ date: SUN, baseShift: 'RD' }), SUN);
        const off = Object.entries(pillStates(d)).filter(([, v]) => v.off).map(([k]) => k).sort();
        assert.deepEqual(off, ['annual_leave', 'other', 'shift', 'sick']);
        assert.equal(d.querySelector('.roster-entry-sunday')?.textContent,
            'Only RDW and Rest Day can be recorded on a Sunday — Sunday work is always Rest Day Working (RDW).');
    });

    test('on Christmas Day only the Other pill is off, and the note says why', () => {
        const d = control(cell({ date: XMAS, christmas: true }), XMAS);
        const off = Object.entries(pillStates(d)).filter(([, v]) => v.off).map(([k]) => k);
        assert.deepEqual(off, ['other']);
        assert.equal(d.querySelector('.roster-entry-sunday')?.textContent, 'An Other day can’t be recorded on Christmas Day.');
    });
});

describe('the words on the control, and nothing else', () => {
    /** The control's visible words, spaces collapsed — a stray value in the markup shows here as text. @param {any} s */
    const words = s => (control(s).body.textContent ?? '').replace(/\s+/g, ' ').trim();
    // Buttons drawn side by side carry no space between them, so their words run together here.
    const PILLS = PILL_TYPES.map(t => TYPES[t].pill).join('');

    test('a weekday with nothing chosen: the question and the pills', () => {
        assert.equal(words(cell()), `What kind of day was it? ${PILLS}`);
    });

    test('a whole shift: the question, the pills, the dash between the boxes, and the hint', () => {
        assert.equal(words(cell({ draft: { type: 'shift', from: '05:55', to: '13:55', open: true } })), `What kind of day was it? ${PILLS} – ✓ this day will be saved`);
    });

    test('an Other day on a worked base day: the second question, the kinds and a free RDW tick', () => {
        const kinds = Object.values(OTHER_FLAVOURS).map(f => f.full).join('');
        assert.equal(words(cell({ draft: { type: 'other', from: '', to: '', open: true } })),
            `What kind of day was it? ${PILLS} Which kind of Other day? ${kinds} Rest Day Working – Choose the kind of Other day above.`);
    });

    test('an absence on a base rest day: the swap question and its two answers', () => {
        assert.equal(words(cell({ baseShift: 'RD', draft: { type: 'sick', from: '', to: '', open: true } })),
            `What kind of day was it? ${PILLS} A rest day on the base roster. Was it a swapped working day? `
            + 'Swapped — record itRest day — leave it Answer the question above — nothing is saved for this day until you do.');
    });
});

describe('an Other day: the kinds, and the RDW tick', () => {
    const other = (/** @type {Record<string, any>} */ o = {}) => cell({ draft: { type: 'other', from: '', to: '', open: true, ...o } });

    test('every kind is offered, none chosen, and the hint asks for one', () => {
        const d = control(other());
        assert.deepEqual([...d.querySelectorAll('.roster-entry-flavour')].map(b => /** @type {HTMLElement} */ (b).dataset.entryFlavour), Object.keys(OTHER_FLAVOURS));
        assert.deepEqual([...d.querySelectorAll('.roster-entry-flavour')].map(b => b.textContent), Object.values(OTHER_FLAVOURS).map(f => f.full));
        assert.ok([...d.querySelectorAll('.roster-entry-flavour')].every(b => !b.classList.contains('is-on') && b.getAttribute('aria-pressed') === 'false'));
        assert.equal(hintOf(d), 'Choose the kind of Other day above.');
        assert.ok(!/Spare/.test(d.querySelector('.roster-entry-other')?.textContent ?? ''), 'Spare is not an Other kind here');
    });

    test('the chosen kind alone is on, and with it the day will be saved', () => {
        const d = control(other({ flavour: 'MEET' }));
        const on = [...d.querySelectorAll('.roster-entry-flavour')].filter(b => b.classList.contains('is-on')).map(b => /** @type {HTMLElement} */ (b).dataset.entryFlavour);
        assert.deepEqual(on, ['MEET']);
        assert.equal(d.querySelector('[data-entry-flavour="MEET"]')?.getAttribute('aria-pressed'), 'true');
        assert.equal(hintOf(d), '✓ this day will be saved');
    });

    test('on a worked base day the RDW tick is free and follows the draft', () => {
        const cb = (/** @type {Document} */ d) => /** @type {HTMLInputElement} */ (d.querySelector('.roster-entry-rdw-cb'));
        assert.equal(cb(control(other())).hasAttribute('checked'), false);
        assert.equal(cb(control(other())).hasAttribute('disabled'), false);
        assert.equal(cb(control(other({ rdw: true }))).hasAttribute('checked'), true);
        assert.equal(control(other()).querySelector('.roster-entry-lock'), null);
    });

    test('on a base rest day the RDW tick is on and locked, and says why', () => {
        const d = control(cell({ baseShift: 'RD', draft: { type: 'other', from: '', to: '', open: true } }));
        const cb = /** @type {HTMLInputElement} */ (d.querySelector('.roster-entry-rdw-cb'));
        assert.equal(cb.hasAttribute('checked'), true);
        assert.equal(cb.hasAttribute('disabled'), true);
        assert.equal(d.querySelector('.roster-entry-lock')?.textContent, '(automatic on a rest day)');
    });

    test('what each answer writes: a kind alone, with RDW, and on a rest day RDW whether ticked or not', () => {
        const s = other({ flavour: 'TRG' });
        commitEntry(s);
        assert.deepEqual(writes(s), [[TUE, 'TRG', false]]);
        const r = other({ flavour: 'TRG', rdw: true });
        commitEntry(r);
        assert.deepEqual(writes(r), [[TUE, 'TRG RDW', false]]);
        const onRest = cell({ baseShift: 'RD', draft: { type: 'other', flavour: 'TRG', from: '', to: '', open: true } });
        commitEntry(onRest);
        assert.deepEqual(writes(onRest), [[TUE, 'TRG RDW', false]]);
    });
});

// ── 2. THE HINT never promises a save that will not happen ───────────────────────────────────────────────────
describe('the hint under the control says what Save will do with this entry', () => {
    /** The hint, and what Save writes, for a draft. @param {Record<string, any>} draft @param {Record<string, any>} [o] */
    const said = (draft, o = {}) => {
        const s = cell({ draft: { from: '', to: '', open: true, ...draft }, ...o });
        commitEntry(s);
        return { hint: hintOf(control(s)), writes: writes(s, `${NAME}|${s.date}`) };
    };

    test('half a shift: asks for both times, writes nothing', () => {
        assert.deepEqual(said({ type: 'shift', from: '05:55' }), { hint: 'Enter both times in 24-hour form, e.g. 06:20', writes: [] });
    });

    test('a whole shift: will be saved, and is', () => {
        assert.deepEqual(said({ type: 'shift', from: '05:55', to: '13:55' }), { hint: '✓ this day will be saved', writes: [[TUE, '05:55-13:55', false]] });
    });

    // The server sends “11:25-10:30” here because it is 23 hours, and typing what the sheet prints saved it, and its pay.
    test('longer than 12 hours: refused, as Change a Shift refuses it; 12 exactly, and a night, are not', () => {
        for (const draft of [{ type: 'shift', from: '11:25', to: '10:30' }, { type: 'rdw', from: '06:00', to: '18:01' }])
            assert.deepEqual(said(draft), { hint: 'Longer than 12 hours, the longest a shift may be', writes: [] }, draft.type);
        assert.equal(said({ type: 'shift', from: '06:00', to: '18:00' }).writes.length, 1);
        assert.equal(said({ type: 'shift', from: '22:00', to: '06:30' }).writes.length, 1);
        assert.deepEqual(said({ type: 'other', flavour: 'MEET', from: '11:25', to: '10:30' }).writes, []);
    });

    test('an impossible time is half a shift', () => {
        assert.deepEqual(said({ type: 'shift', from: '29:00', to: '13:55' }).writes, []);
    });

    test('equal start and end: refused, and the hint says why', () => {
        assert.deepEqual(said({ type: 'shift', from: '06:00', to: '06:00' }), { hint: 'Start and end times are the same', writes: [] });
    });

    test('an Other day with one time: the grammar’s own error, capitalised; nothing written', () => {
        const r = said({ type: 'other', flavour: 'TRG', from: '07:00' });
        assert.equal(r.hint, 'Fill in both times, or leave both blank to use the default hours');
        assert.deepEqual(r.writes, []);
    });

    test('the base roster’s own day: nothing new is recorded, and nothing is written', () => {
        assert.deepEqual(said({ type: 'shift', from: '06:20', to: '13:45' }),
            { hint: '✓ The same as the base roster — nothing new is recorded for this day.', writes: [] });
    });

    test('a rest day over a base rest day: nothing new, nothing written', () => {
        assert.deepEqual(said({ type: 'correction' }, { baseShift: 'RD' }),
            { hint: '✓ A rest day on the base roster too — nothing new is recorded for this day.', writes: [] });
    });

    test('a rest day over a worked base day IS written', () => {
        assert.deepEqual(said({ type: 'correction' }), { hint: '✓ this day will be saved', writes: [[TUE, 'RD', false]] });
    });

    test('an absence on a base rest day asks; each answer says what it does, and only "Swapped" writes', () => {
        assert.deepEqual(said({ type: 'sick' }, { baseShift: 'RD' }),
            { hint: 'Answer the question above — nothing is saved for this day until you do.', writes: [] });
        assert.deepEqual(said({ type: 'sick', swap: 'yes' }, { baseShift: 'RD' }),
            { hint: '✓ this day will be saved, as a swapped working day', writes: [[TUE, 'SICK', true]] });
        assert.deepEqual(said({ type: 'sick', swap: 'no' }, { baseShift: 'RD' }),
            { hint: 'A rest day — nothing will be recorded for this day.', writes: [] });
    });

    test('an absence on a base rest day on Christmas Day asks nothing and records nothing, even answered "Swapped"', () => {
        const r = said({ type: 'sick', swap: 'yes' }, { baseShift: 'RD', date: XMAS, christmas: true });
        assert.deepEqual(r, { hint: 'The app’s Christmas leave decides 25 and 26 December — nothing is recorded for this day.', writes: [] });
        const s = cell({ baseShift: 'RD', date: XMAS, christmas: true, draft: { type: 'sick', from: '', to: '', open: true } });
        assert.equal(control(s).querySelector('[data-entry-swap]'), null, 'the swap question on Christmas Day');
        assert.equal(entryLeftAsRest(s), true);
    });

    test('the swap question is drawn only where it is asked, with the answer pressed', () => {
        const ask = control(cell({ baseShift: 'RD', draft: { type: 'sick', from: '', to: '', open: true, swap: 'no' } }));
        assert.equal(ask.querySelector('.roster-entry-swap .roster-entry-q')?.textContent, 'A rest day on the base roster. Was it a swapped working day?');
        assert.equal(ask.querySelector('[data-entry-swap="no"]')?.getAttribute('aria-pressed'), 'true');
        assert.ok(ask.querySelector('[data-entry-swap="no"]')?.classList.contains('is-on'));
        assert.equal(ask.querySelector('[data-entry-swap="yes"]')?.getAttribute('aria-pressed'), 'false');
        assert.equal(control(cell({ draft: { type: 'sick', from: '', to: '', open: true } })).querySelector('[data-entry-swap]'), null, 'asked on a worked day');
        assert.equal(control(cell({ baseShift: 'RD', draft: { type: 'annual_leave', from: '', to: '', open: true } })).querySelector('[data-entry-swap]'), null, 'asked of leave');
    });

    test('a worked shift entered on a Sunday is written as rest-day working', () => {
        const s = cell({ date: SUN, baseShift: 'RD', draft: { type: 'rdw', from: '09:00', to: '17:00', open: true } });
        commitEntry(s);
        assert.deepEqual(writes(s, `${NAME}|${SUN}`), [[SUN, 'RDW|09:00-17:00', false]]);
    });
});

// ── 3. A PRESS INSIDE THE CONTROL ────────────────────────────────────────────────────────────────────────────
describe('entryClick: what each press does to the draft and the entry', () => {
    /** A pressed element: its data attributes and classes, as the browser hands them. @param {string} html */
    const el = (html) => /** @type {HTMLElement} */ (domFrom(html).document.body.firstElementChild);

    test('a type pressed chooses it; pressed again it un-chooses, and the entry goes', () => {
        const s = cell({ draft: { type: null, from: '05:55', to: '13:55', open: false } });
        assert.equal(entryClick(el('<button data-entry-type="shift"></button>'), s), true);
        assert.equal(s.draft.type, 'shift');
        assert.equal(s.draft.open, true, 'a press inside the editor left it marked shut');
        assert.equal(s.chosen, 'entered');
        assert.deepEqual(writes(s), [[TUE, '05:55-13:55', false]]);
        entryClick(el('<button data-entry-type="shift"></button>'), s);
        assert.equal(s.draft.type, null);
        assert.equal(s.chosen, null);
        assert.deepEqual(writes(s), []);
    });

    test('a kind pressed chooses it; pressed again it un-chooses', () => {
        const s = cell({ draft: { type: 'other', from: '', to: '', open: true } });
        entryClick(el('<button data-entry-flavour="TEAM"></button>'), s);
        assert.equal(s.draft.flavour, 'TEAM');
        assert.deepEqual(writes(s), [[TUE, 'TEAM', false]]);
        entryClick(el('<button data-entry-flavour="TEAM"></button>'), s);
        assert.equal(s.draft.flavour, null);
        assert.deepEqual(writes(s), []);
    });

    test('the RDW tick reads the box as it now stands', () => {
        const s = cell({ draft: { type: 'other', flavour: 'TRG', from: '', to: '', open: true } });
        const box = /** @type {HTMLInputElement} */ (el('<input type="checkbox" class="roster-entry-rdw-cb">'));
        box.checked = true;
        entryClick(box, s);
        assert.equal(s.draft.rdw, true);
        assert.deepEqual(writes(s), [[TUE, 'TRG RDW', false]]);
        box.checked = false;
        entryClick(box, s);
        assert.equal(s.draft.rdw, false);
        assert.deepEqual(writes(s), [[TUE, 'TRG', false]]);
    });

    test('a swap answer is taken as yes or no, and a new kind takes it back', () => {
        const s = cell({ baseShift: 'RD', draft: { type: 'other', from: '', to: '', open: true } });
        const sick = cell({ baseShift: 'RD', draft: { type: 'sick', from: '', to: '', open: true } });
        entryClick(el('<button data-entry-swap="yes"></button>'), sick);
        assert.equal(sick.draft.swap, 'yes');
        entryClick(el('<button data-entry-swap="anything"></button>'), sick);
        assert.equal(sick.draft.swap, 'no', 'an answer that is not "yes" is not a swap');
        s.draft.swap = 'yes';
        entryClick(el('<button data-entry-flavour="TRG"></button>'), s);
        assert.equal(s.draft.swap, undefined, 'a new kind kept the old answer');
    });

    test('a press on anything else is not the control’s, and changes nothing', () => {
        const s = cell({ draft: { type: 'shift', from: '05:55', to: '13:55', open: true } });
        commitEntry(s);
        const before = JSON.stringify(s);
        assert.equal(entryClick(el('<span class="roster-act"></span>'), s), false);
        assert.equal(JSON.stringify(s), before);
    });
});

describe('an absence answered "Swapped", then "Rest day — leave it"', () => {
    afterEach(() => restore());
    test('is no longer an entry: nothing written, and a redraw shows the Enter button unpressed', () => {
        const s = cell({ baseShift: 'RD', draft: { type: 'sick', from: '', to: '', open: true } });
        const el = (/** @type {string} */ v) => /** @type {HTMLElement} */ (domFrom(`<button data-entry-swap="${v}"></button>`).document.body.firstElementChild);
        entryClick(el('yes'), s);
        assert.equal(s.chosen, 'entered', 'premise');
        entryClick(el('no'), s);
        assert.equal(s.entered, null, 'the row still read as entered with nothing entered');
        assert.equal(s.chosen, 'free', 'an answer, as the same button is on a row the roster printed an absence on');
        assert.deepEqual(writes(s), []);
        const rowEl = drawRow(s);
        assert.equal(rowEl.querySelector('.roster-choice-btn--enter')?.getAttribute('aria-pressed'), 'false');
        assert.equal(rowEl.querySelector('.roster-act')?.textContent, 'Not recorded');
    });

    // The same button cleared an earlier upload's shift where the roster printed the absence, and left it standing where
    // the cell could not be read: the person was still down to work a day the admin had just called a rest day.
    test('takes off what an EARLIER UPLOAD put on the day, and says so; a hand-made entry stays, and so does its tag', () => {
        for (const [savedSource, clears] of /** @type {Array<[string, boolean]>} */ ([['roster_import', true], ['manual', false]])) {
            const s = cell({ baseShift: 'RD', savedId: 'old', savedValue: WORKED, savedSource, draft: { type: 'sick', from: '', to: '', open: true, swap: 'no' } });
            commitEntry(s);
            const sent = collectRosterWrites(new Map([[KEY, s]]));
            assert.deepEqual(sent.map((/** @type {any} */ w) => [w.replaceId, w.value, w.deleteOnly]), clears ? [['old', null, true]] : [], savedSource);
            const rowEl = drawRow(s);
            assert.equal(rowEl.querySelector('.roster-act')?.textContent, clears ? 'Will clear' : 'Not recorded');
            assert.equal(/The entry saved there now is cleared/.test(rowEl.querySelector('.roster-entry-hint')?.textContent ?? ''), clears);
            restore();
        }
    });

    // "Skip" was lit on a row whose tag said "Will clear", and pressing it took the clear away (27 Dec 2026).
    test('is an answer, so Skip is not lit — as the row is first drawn, and as it is painted', () => {
        const s = cell({ baseShift: 'RD', options: READINGS, savedId: 'old', savedValue: WORKED, savedSource: 'roster_import', draft: { type: 'sick', from: '', to: '', open: true } });
        const skip = (/** @type {Element} */ row) => row.querySelector('[data-opt="skip"]')?.getAttribute('aria-pressed');
        const rowEl = drawRow(s);
        assert.equal(skip(rowEl), 'true', 'premise: nothing answered yet');
        s.draft = { ...s.draft, swap: 'no' };
        commitEntry(s);
        paintUnreadableRow(rowEl, s);
        assert.deepEqual([rowEl.querySelector('.roster-act')?.textContent, skip(rowEl)], ['Will clear', 'false']);
        restore();
        assert.equal(skip(drawRow(s)), 'false');
    });

    // Two readings, one picked, then "Neither — enter it", Absent, "Rest day — leave it": the row said "Not recorded" and
    // Save wrote the reading.
    test('un-picks a reading chosen before it: "Not recorded" is what Save does', () => {
        const s = cell({ baseShift: 'RD', options: [{ value: WORKED, display: WORKED, guarded: null }], chosen: 0,
            draft: { type: 'sick', from: '', to: '', open: true, swap: 'no' } });
        commitEntry(s);
        assert.deepEqual(writes(s), []);
        const xmas = cell({ date: '2026-12-25', christmas: true, baseShift: 'RD', options: [{ value: WORKED, display: WORKED, guarded: null }], chosen: 0,
            draft: { type: 'sick', from: '', to: '', open: true } });
        commitEntry(xmas);
        assert.deepEqual(writes(xmas), [], 'Christmas Day decides itself, so the pick goes there too');
    });

    test('until it is answered the pick stands, and the hint says that rather than "nothing is saved"', () => {
        const at = (/** @type {any} */ chosen) => cell({ baseShift: 'RD', options: [{ value: WORKED, display: WORKED, guarded: null }], chosen,
            draft: { type: 'sick', from: '', to: '', open: true } });
        assert.match(entryControlHtml(KEY, at(0), TUE), /until you do, the reading you chose is what will be saved/);
        assert.match(entryControlHtml(KEY, at(null), TUE), /nothing is saved for this day until you do/);
    });

    test('a kind that needs times takes the answer back, and so does a finished shift', () => {
        const s = cell({ baseShift: 'RD', savedId: 'old', savedSource: 'roster_import', draft: { type: 'sick', from: '', to: '', open: true, swap: 'no' } });
        commitEntry(s);
        s.draft = { type: 'rdw', from: '', to: '', open: true };
        commitEntry(s);
        assert.equal(s.chosen, null, 'half typed, and Save would still clear the day');
        s.draft = { type: 'rdw', from: '06:20', to: '14:20', open: true };
        commitEntry(s);
        assert.deepEqual(writes(s), [[TUE, 'RDW|06:20-14:20', false]], 'the finished shift, and not the clearing it replaced');
    });
});

test('an entry the same as the base roster says what becomes of the one saved there now', () => {
    const on = (/** @type {string|null} */ savedId) => entryControlHtml(KEY, cell({ baseShift: 'RD', savedId, savedSource: 'manual', draft: { type: 'correction', from: '', to: '', open: true } }), TUE);
    assert.match(on('old'), /nothing new is recorded for this day\. The entry saved there now is cleared\./);
    assert.doesNotMatch(on(null), /is cleared/);
});

describe('commitEntry: a half-finished entry is nothing, and never un-picks a reading', () => {
    test('an entry that stops composing clears the entry it had', () => {
        const s = cell({ draft: { type: 'shift', from: '05:55', to: '13:55', open: true } });
        commitEntry(s);
        assert.equal(s.chosen, 'entered');
        s.draft.to = '13:5';
        commitEntry(s);
        assert.equal(s.entered, null);
        assert.equal(s.chosen, null);
    });

    test('a picked reading stays picked while an entry is half typed beside it', () => {
        const s = cell({ options: [{ value: WORKED, display: WORKED, guarded: null }, { value: '05:55-13:55', display: '05:55-13:55', guarded: null }],
            chosen: 1, draft: { type: 'shift', from: '05:5', to: '', open: true } });
        commitEntry(s);
        assert.equal(s.chosen, 1, 'a half-typed entry un-picked the reading');
        assert.deepEqual(writes(s), [[TUE, '05:55-13:55', false]]);
    });

    test('an unanswered absence on a rest day does not un-pick a reading either', () => {
        const s = cell({ baseShift: 'RD', options: [{ value: 'AL', display: 'AL', guarded: null }], chosen: 0,
            draft: { type: 'sick', from: '', to: '', open: true } });
        commitEntry(s);
        assert.equal(s.chosen, 0);
        assert.equal(s.entered, null);
    });
});

// ── 4. THE ROW AROUND THE CONTROL, in a real DOM ─────────────────────────────────────────────────────────────
/** @type {() => void} */ let restore = () => {};
/** @type {Document} */ let doc;
const esc = (/** @type {any} */ v) => escapeHtml(String(v ?? ''));
/** Draw the review's own row for `s` and return it. @param {any} s */
function drawRow(s) {
    const r = reviewRow({ key: KEY, s, date: s.date, dayName: 'Tue', dateStr: '16 Jun', shiftDisplay: esc, savedShiftDisplay: (/** @type {any} */ x) => esc(x.savedValue) });
    ({ document: doc } = domFrom(`<div class="${r.className}" data-key="${KEY}">${r.html}</div>`));
    restore = installDom(doc);
    return /** @type {HTMLElement} */ (doc.querySelector('.roster-change-row'));
}
const READINGS = [{ value: WORKED, display: WORKED, guarded: null }, { value: '05:55-13:55', display: '05:55-13:55', guarded: null }];

describe('opening, redrawing and painting the row', () => {
    beforeEach(() => { restore = () => {}; });
    afterEach(() => restore());

    test('toggleEntry opens the editor straight after a lone Enter button, once, and closes it', () => {
        const s = cell({ draft: { type: null, from: '', to: '', open: false } });
        const rowEl = drawRow(s);
        const btn = /** @type {HTMLElement} */ (rowEl.querySelector('.roster-choice-btn--enter'));
        toggleEntry(rowEl, btn, KEY, s, toggleEntryOpen(s));
        assert.equal(btn.nextElementSibling?.className, 'roster-entry', 'the editor opened somewhere other than under its button');
        assert.ok(btn.classList.contains('is-open'));
        toggleEntry(rowEl, btn, KEY, s, true);
        assert.equal(rowEl.querySelectorAll('.roster-entry').length, 1, 'a second open drew a second editor');
        toggleEntry(rowEl, btn, KEY, s, toggleEntryOpen(s));
        assert.equal(rowEl.querySelector('.roster-entry'), null);
        assert.ok(!btn.classList.contains('is-open'));
    });

    test('on a row with readings the editor opens after the whole group of buttons', () => {
        const s = cell({ options: READINGS, draft: { type: null, from: '', to: '', open: false } });
        const rowEl = drawRow(s);
        const btn = /** @type {HTMLElement} */ (rowEl.querySelector('.roster-choice-btn--enter'));
        toggleEntry(rowEl, btn, KEY, s, toggleEntryOpen(s));
        assert.equal(rowEl.querySelector('.roster-pick')?.nextElementSibling?.className, 'roster-entry');
        assert.equal(btn.nextElementSibling, null, 'the editor was put inside the button group');
    });

    test('redrawEntry redraws only the editor, from the state, and focus stays on the pressed pill', () => {
        const s = cell({ draft: { type: null, from: '', to: '', open: true } });
        const rowEl = drawRow(s);
        const pill = /** @type {HTMLElement} */ (rowEl.querySelector('[data-entry-type="shift"]'));
        pill.focus();
        entryClick(pill, s);
        redrawEntry(rowEl, KEY, s);
        const now = /** @type {HTMLElement} */ (rowEl.querySelector('[data-entry-type="shift"]'));
        assert.notEqual(now, pill, 'premise: the pill was replaced');
        assert.equal(now.getAttribute('aria-pressed'), 'true');
        assert.equal(rowEl.querySelectorAll('.roster-entry-time').length, 2);
        assert.equal(doc.activeElement, now, 'focus fell out of the control on a redraw');
    });

    test('…on the same kind, the same swap answer and the RDW tick too', () => {
        const s = cell({ baseShift: WORKED, draft: { type: 'other', from: '', to: '', open: true } });
        const rowEl = drawRow(s);
        /** @type {HTMLElement} */ (rowEl.querySelector('[data-entry-flavour="UNION"]')).focus();
        redrawEntry(rowEl, KEY, s);
        assert.equal(/** @type {HTMLElement} */ (doc.activeElement).dataset.entryFlavour, 'UNION');
        /** @type {HTMLElement} */ (rowEl.querySelector('.roster-entry-rdw-cb')).focus();
        redrawEntry(rowEl, KEY, s);
        assert.ok(/** @type {HTMLElement} */ (doc.activeElement).classList.contains('roster-entry-rdw-cb'));
        const r = cell({ baseShift: 'RD', draft: { type: 'sick', from: '', to: '', open: true } });
        const rowR = drawRow(r);
        /** @type {HTMLElement} */ (rowR.querySelector('[data-entry-swap="no"]')).focus();
        redrawEntry(rowR, KEY, r);
        assert.equal(/** @type {HTMLElement} */ (doc.activeElement).dataset.entrySwap, 'no');
    });

    test('when the focused control is gone after the redraw, focus goes to the Enter button; unfocused, it is left alone', () => {
        const s = cell({ draft: { type: 'other', from: '', to: '', open: true } });
        const rowEl = drawRow(s);
        /** @type {HTMLElement} */ (rowEl.querySelector('[data-entry-flavour="TRG"]')).focus();
        s.draft.type = 'shift';   // the kinds are gone
        redrawEntry(rowEl, KEY, s);
        assert.ok(/** @type {HTMLElement} */ (doc.activeElement).classList.contains('roster-choice-btn--enter'));
        const t = cell({ draft: { type: null, from: '', to: '', open: true } });
        const rowT = drawRow(t);
        t.draft.type = 'shift';
        redrawEntry(rowT, KEY, t);
        assert.equal(doc.activeElement, doc.body, 'a redraw nobody was focused in took the focus');
        assert.equal(rowT.querySelector('[data-entry-type="shift"]')?.getAttribute('aria-pressed'), 'true');
    });

    test('redrawEntry on a row with no editor does nothing', () => {
        const s = cell({ draft: { type: null, from: '', to: '', open: false } });
        const rowEl = drawRow(s);
        const before = rowEl.outerHTML;
        redrawEntry(rowEl, KEY, { ...s, draft: { type: 'shift', from: '', to: '', open: true } });
        assert.equal(rowEl.outerHTML, before);
    });
});

describe('paintUnreadableRow keeps the row saying what Save will do', () => {
    beforeEach(() => { restore = () => {}; });
    afterEach(() => restore());
    const act = (/** @type {Element} */ r) => /** @type {HTMLElement} */ (r.querySelector('.roster-act'));
    const note = (/** @type {Element} */ r) => r.querySelector('.roster-remove-note')?.textContent;
    const enter = (/** @type {Element} */ r) => /** @type {HTMLElement} */ (r.querySelector('.roster-choice-btn--enter'));

    test('an entry completed: "Your entry", untinted, the button says change it and is pressed, the hint says saved', () => {
        const s = cell({ draft: { type: 'shift', from: '05:55', to: '', open: true } });
        const rowEl = drawRow(s);
        assert.ok(rowEl.classList.contains('roster-change-unreadable'), 'premise');
        s.draft.to = '13:55';
        commitEntry(s);
        paintUnreadableRow(rowEl, s);
        assert.equal(act(rowEl).textContent, 'Your entry');
        assert.ok(act(rowEl).classList.contains('act-choice'));
        assert.ok(!act(rowEl).classList.contains('act-read'));
        assert.ok(!rowEl.classList.contains('roster-change-unreadable'));
        assert.equal(note(rowEl), '✓ you entered the shift below');
        assert.equal(enter(rowEl).textContent, 'Entered — change it');
        assert.equal(enter(rowEl).getAttribute('aria-pressed'), 'true');
        assert.ok(enter(rowEl).classList.contains('is-chosen'));
        assert.equal(rowEl.querySelector('.roster-entry-hint')?.textContent, '✓ this day will be saved');
    });

    test('an entry undone: back to "Couldn’t read", tinted, and the button’s idle words', () => {
        const s = cell({ draft: { type: 'shift', from: '05:55', to: '13:55', open: true } });
        commitEntry(s);
        const rowEl = drawRow(s);
        s.draft.to = '';
        commitEntry(s);
        paintUnreadableRow(rowEl, s);
        assert.equal(act(rowEl).textContent, 'Couldn’t read');
        assert.ok(act(rowEl).classList.contains('act-read'));
        assert.ok(!act(rowEl).classList.contains('act-choice'));
        assert.ok(rowEl.classList.contains('roster-change-unreadable'));
        assert.equal(note(rowEl), 'check the paper roster, or enter it below');
        assert.equal(enter(rowEl).textContent, 'Enter the shift');
        assert.equal(enter(rowEl).getAttribute('aria-pressed'), 'false');
        assert.ok(!enter(rowEl).classList.contains('is-chosen'));
        assert.equal(rowEl.querySelector('.roster-entry-hint')?.textContent, 'Enter both times in 24-hour form, e.g. 06:20');
    });

    test('an absence answered "Rest day — leave it": "Not recorded", untinted, and the note says nothing is recorded', () => {
        const s = cell({ baseShift: 'RD', draft: { type: 'sick', from: '', to: '', open: true, swap: 'no' } });
        commitEntry(s);
        const rowEl = drawRow(cell({ baseShift: 'RD' }));
        paintUnreadableRow(rowEl, s);
        assert.equal(act(rowEl).textContent, 'Not recorded');
        assert.ok(act(rowEl).classList.contains('act-none'));
        assert.ok(!act(rowEl).classList.contains('act-read'));
        assert.ok(!rowEl.classList.contains('roster-change-unreadable'));
        assert.equal(note(rowEl), 'a rest day — nothing is recorded');
    });

    test('a row with readings: the picked one lit, Skip lit only when nothing is, and the button keeps its own words', () => {
        const s = cell({ options: READINGS, draft: { type: null, from: '', to: '', open: false } });
        const rowEl = drawRow(s);
        const lit = () => [...rowEl.querySelectorAll('.roster-pick [data-opt]')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => /** @type {HTMLElement} */ (b).dataset.opt);
        assert.deepEqual(lit(), ['skip']);
        pickReading(s, '1');
        paintUnreadableRow(rowEl, s);
        assert.deepEqual(lit(), ['1']);
        assert.ok(rowEl.querySelector('[data-opt="1"]')?.classList.contains('is-chosen'));
        assert.ok(!rowEl.querySelector('[data-opt="skip"]')?.classList.contains('is-chosen'));
        assert.equal(act(rowEl).textContent, 'Your choice');
        // An entry made instead: neither reading nor Skip is lit, and the button says "Entered — change it".
        s.draft = { type: 'shift', from: '07:00', to: '15:00', open: true };
        commitEntry(s);
        paintUnreadableRow(rowEl, s);
        assert.deepEqual(lit(), ['enter']);
        assert.equal(enter(rowEl).textContent, 'Entered — change it');
        // Undone: back to Skip, and the options row's own idle words.
        s.draft = { type: null, from: '', to: '', open: false };
        commitEntry(s);
        paintUnreadableRow(rowEl, s);
        assert.deepEqual(lit(), ['skip']);
        assert.equal(enter(rowEl).textContent, 'Neither — enter it', 'the options row’s button took the other row’s words');
    });

    test('a shut editor leaves the row, and the button is no longer marked open', () => {
        const s = cell({ draft: { type: 'shift', from: '', to: '', open: true } });
        const rowEl = drawRow(s);
        assert.ok(rowEl.querySelector('.roster-entry') && enter(rowEl).classList.contains('is-open'), 'premise');
        s.draft = { ...s.draft, open: false };
        paintUnreadableRow(rowEl, s);
        assert.equal(rowEl.querySelector('.roster-entry'), null);
        assert.ok(!enter(rowEl).classList.contains('is-open'));
    });

    test('the tag is a decision only once something WILL be written — on a row with readings and on one without', () => {
        const at = (/** @type {Record<string, any>} */ o) => { const { text, cls } = unreadableTag(cell({ draft: undefined, ...o })); return [text, cls]; };
        const UNREAD = ['Couldn’t read', 'act-read'], entry = { value: WORKED, display: WORKED, guarded: null };
        assert.deepEqual([at({}), at({ options: READINGS })], [UNREAD, UNREAD], 'two readings offered and none picked is no decision');
        assert.deepEqual([at({ options: READINGS, chosen: 0 }), at({ options: READINGS, chosen: 1 })], [['Your choice', 'act-choice'], ['Your choice', 'act-choice']]);
        assert.deepEqual([at({ chosen: 'entered', entered: entry }), at({ chosen: 'entered', entered: entry, options: READINGS })], [['Your entry', 'act-choice'], ['Your entry', 'act-choice']]);
        assert.deepEqual([at({ chosen: 'entered', options: READINGS }), at({ chosen: 5, options: READINGS })], [UNREAD, UNREAD], 'nothing behind the answer: nothing is written');
    });

    test('a cell whose editor was never opened has no draft, and nothing about it throws or is entered', () => {
        const s = cell({ draft: undefined });
        assert.doesNotThrow(() => commitEntry(s));
        assert.equal(s.entered, null);
        assert.equal(entryLeftAsRest(s), false);
        assert.doesNotThrow(() => paintUnreadableRow(drawRow(cell({ draft: { type: 'shift', from: '', to: '', open: true } })), s));
    });

    test('nothing to paint is no error', () => {
        assert.doesNotThrow(() => { paintUnreadableRow(undefined, cell()); paintUnreadableRow(drawRow(cell()), undefined); });
        assert.deepEqual(unreadableTag(undefined), { text: 'Couldn’t read', cls: 'act-read' });
    });
});

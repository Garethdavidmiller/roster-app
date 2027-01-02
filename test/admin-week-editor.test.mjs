// @lane unit
// @ts-nocheck
/**
 * admin-week-editor.test.mjs — the week grid, by the rules whose failure is SILENT: the screen says it confidently, wrong.
 *
 *   THROWING AWAY WORK STAGED AND NOT YET SAVED. `_hasStagedEdits` stops a background refresh repainting over an admin
 *   mid-edit, and counts BOTH directions: a row given a type, and a prefilled row un-ticked (a staged REMOVAL). Counting only
 *   the first has shipped: removals were discarded, with nothing on screen to look wrong, and a phantom warning stayed.
 *
 *   A WEEK NOBODY HAS READ LOOKING LIKE A WEEK WITH NOTHING IN IT. The load is staged per member, so the grid can be asked to
 *   draw somebody whose slice never arrived: seven base-roster days are what a clear week looks like. "Loading…" over a load
 *   that has FAILED is the same false claim: they wait instead of retrying.
 *
 *   THE BASE COLUMN NAMING A SHIFT INSTEAD OF STATING IT. "Early" is a classification; 07:00–15:00 is the fact a manager checks
 *   against the paper roster.
 *
 * WHAT THE DOM HERE IS, AND WHAT IT IS NOT
 *
 * A hand-rolled fake for the grid AS WRITTEN: the markup is asserted as text, and a parser would repair what one of those
 * checks is there to catch (the preview's nesting). `innerHTML` is a string, so the grid is built with no existing override
 * unless a case needs one for its row's note: every path after the markup is guarded on an element the fake returns as absent.
 * The row's STATES — prefill, a pill on and off, a kept draft — are run below on that markup parsed in a real DOM
 * (`draftRow`); a tap on a drawn row is test/admin-week-collect.test.mjs's and e2e/admin-week-grid.spec.js's.
 *
 * THE FAKES ANSWER FOR THE MEMBER ON THE PAGE AND FOR NOBODY ELSE (`onPage`): asked about another name, the store
 * gives the opposite answer and the records are empty. Answering whoever was asked, they let the grid draw one
 * member's week over another member's read with every case here green.
 */

import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';

// The fake document

/** @type {Map<string, any>} */
const byId = new Map();

function makeEl(tag = 'div') {
    const el = {
        tagName: tag.toUpperCase(),
        dataset: {},
        style: {},
        innerHTML: '',
        textContent: '',
        hidden: false,
        disabled: false,
        checked: false,
        value: '',
        children: [],
        className: '',
        classList: {
            add(c)      { const s = new Set(el.className.split(' ').filter(Boolean)); s.add(c);    el.className = [...s].join(' '); },
            remove(c)   { const s = new Set(el.className.split(' ').filter(Boolean)); s.delete(c); el.className = [...s].join(' '); },
            contains(c) { return el.className.split(' ').includes(c); },
            toggle(c, on) { if (on === undefined ? el.classList.contains(c) : !on) el.classList.remove(c); else el.classList.add(c); },
        },
        appendChild(child) { el.children.push(child); return child; },
        // A week holding a bank holiday or Christmas appends its badge legend this way.
        insertAdjacentHTML(_where, html) { el.innerHTML += html; },
        // Not a parser: the markup this module writes is asserted as text, and every consumer of a
        // lookup inside it is guarded on the element being absent.
        querySelector()    { return null; },
        querySelectorAll() { return []; },
        setAttribute()     {},
        getAttribute()     { return null; },
        addEventListener() {},
        focus()            {},
        remove()           {},
    };
    return el;
}

/** Register an element under an id so `document.getElementById` finds it. */
function put(id, el = makeEl()) { byId.set(id, el); return el; }
/** The member chosen on the page (#fieldMember), whom every fake below answers for. */
const onPage = () => byId.get('fieldMember')?.value ?? '';

globalThis.document = {
    getElementById: id => byId.get(id) ?? null,
    createElement:  tag => makeEl(tag),
    querySelector:  () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    body: { classList: { add() {}, remove() {}, toggle() {} } },
    head: { appendChild() {} },
};

// admin-override-store is the staged load: what the grid is allowed to assume it knows
let _authority = true;
let _failed    = false;
const _loadCalls = [];
/** Every record the page holds: the preview's rules read the days round the week from these. */
const EVERY_RECORD = [{ id: 'x' }];
mock.module('../admin-override-store.js', {
    namedExports: {
        hasOverrideAuthorityFor: name => (name === onPage() ? _authority : !_authority),
        loadFailedFor:           name => (name === onPage() ? _failed : !_failed),
        loadOverrides:           (...a) => { _loadCalls.push(a); },
        getAllOverrides:         () => EVERY_RECORD,
        withManualDuplicates:    ids => ids.flatMap(id => [id, `${id}-older`]),
    },
});

// The preview's per-day lines need a parser to collect; a test that wants some sets them here. The rest is the real module.
let _previewLines = new Map();
/** The days the save's plan leaves alone, as `previewChanges` answers them (admin-day-change.js). @type {string[]} */
let _leftAlone = [];
/** The days of rest-day leave whose warning is not accepted yet, which Save refuses. @type {string[]} */
let _waiting = [];
/** What the plan was asked about besides the week: every record, whose it is, and may the reader override. @type {any} */
let _askedWith = null;
/** Is something to be put right before, or as, it is saved? */ let _needsYou = false;
/** The days that stop the save. @type {string[]} */ let _stops = [];
const _realDayChange = await import('../admin-day-change.js');
mock.module('../admin-day-change.js', {
    namedExports: { ..._realDayChange, previewChanges: (_rows, name, _grid, ovByDate, o) => { const right = name === onPage() && ovByDate === _dateMap; _askedWith = o;
        return { changes: right ? _previewLines : new Map(), leftAlone: right ? _leftAlone : [], waiting: right ? _waiting : [], stops: _stops, asks: [], askAdmin: false, needsYou: _needsYou, years: '' }; } },
});

const { _hasStagedEdits, buildWeekGridInto, renderWeekGrid, updateSaveBtn, initWeekEditor, setSaveInFlight }
    = await import('../admin-week-editor.js');
const { rosteredWords } = await import('../admin-week-row-state.js');
const { teamMembers, getBaseShift, getPatternShift, isWorkedShift, getShiftBadge, CONFIG } = await import('../roster-data.js');
const { getSpecialDayBadges } = await import('../special-days.js');
// An INVENTED colleague on fixed pattern 3, the training pattern (a bare TRG Mon–Fri) — test-fixtures/invented-members.mjs.
const { serveInventedRows, inventedRow } = await import('../test-fixtures/invented-members.mjs');
serveInventedRows(teamMembers, [inventedRow({ name: 'M. Caexample', rosterType: 'fixed', currentWeek: 3 })]);
// …and one on the main line due at work on Christmas Day and Boxing Day 2026.
const dueRows = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ name: 'Q. Dueexample', currentWeek: i + 1 }))
    .filter(m => [25, 26].every(d => isWorkedShift(getPatternShift(m, new Date(2026, 11, d)))));
serveInventedRows(teamMembers, dueRows.slice(0, 1));
const { formatISO } = await import('../date-format.js');
const { isChristmasLeaveDay } = await import('../christmas-leave.js');

const _changed = [];
/** What the editor said its saves were doing, in order. @type {any[]} */
const sent = [];
/** The records the grid is drawn over: none, except where a test puts one (see the header). */
let _dateMap = new Map();
const memberDateMap = name => (name === onPage() ? _dateMap : new Map());
initWeekEditor({
    canPickMember: true,
    markChanged: () => { _changed.push(1); },
    memberDateMap,
    onSending: s => sent.push(s),
});

// THE ROWS A STATE IS RUN ON ARE THE EDITOR'S OWN: a worked weekday's markup as `buildWeekGridInto` writes it, nothing
// recorded, parsed afresh for each case in a real DOM (test/fake-dom.mjs) — so every control is found, or not, by the
// selector the module asks for. What the grid derives from the roster (the day, a rest day, a pill off) the case sets.
const { document: rowDoc } = domFrom('');
put('fieldMember').value = 'M. Caexample';
// Built once, here, while nothing is recorded — and if building THROWS, the error is kept and thrown again by every case
// that needs a row: a fault in the builder then fails those tests by name, where a throw as this file loads names none.
const ROW_MARKUP = (() => {
    try { const week = makeEl(); buildWeekGridInto(week, '2026-12-08'); return /** @type {string} */ (week.children.find(c => c.dataset.date === '2026-12-08').innerHTML); }
    catch (e) { return /** @type {Error} */ (e); }
})();

/** A `.day-row` with every control the row-state module and the save collector reach for. */
function draftRow({ date = '2026-12-08', type = '', existingId = '', prefilled = false, start = '', end = '',
                    alSwapAsk = '', baseIsRd = '', disabled = [], spareChipOn = false } = {}) {
    const r = rowDoc.createElement('div');
    r.className = 'day-row' + (prefilled ? ' prefilled-existing' : '');
    if (typeof ROW_MARKUP !== 'string') throw ROW_MARKUP;
    r.innerHTML = ROW_MARKUP;
    Object.assign(r.dataset, { date, alSwapAsk, baseIsRd }, type && { type }, existingId && { existingId });
    const one = sel => r.querySelector(sel), all = sel => [...r.querySelectorAll(sel)];
    const pills = all('.type-pill-btn'), flavours = all('.other-flavour-btn');
    for (const p of pills) { p.disabled = disabled.includes(p.dataset.type); p.classList.toggle('active', p.dataset.type === type); }
    if (spareChipOn) flavours.find(f => f.dataset.flavour === 'SPARE').classList.add('active');
    const startEl = one('.day-start'), endEl = one('.day-end');
    startEl.value = start; endEl.value = end;
    return { r, pills, startEl, endEl, swapBox: one('.col-al-swap'), swapBtns: all('.al-swap-btn'), flavours,
        rdwCb: one('.other-rdw-cb'), checkbox: one('.day-cb'), rdHint: one('.col-rd-hint') };
}
/** That row alone, in one of the four states the grid can hold it in. */
const row = (state) => draftRow(state).r;
/** A grid element holding `rows`. */
const gridOf = (rows) => { const g = rowDoc.createElement('div'); g.append(...rows); return g; };
/** Install a #weekGrid holding `rows`. */
const grid = (rows) => put('weekGrid', gridOf(rows));

beforeEach(() => {
    byId.clear();
    _authority = true;
    _failed    = false;
    _loadCalls.length = 0;
    _changed.length   = 0;
});

// THROWING AWAY STAGED WORK

test('the sentence that said why a save was refused goes with the last red day, however that went, and not before', () => {
    let cleared = 0;
    initWeekEditor({ canPickMember: true, markChanged: () => {}, memberDateMap, clearRefusal: () => { cleared++; } });
    for (const id of ['saveBtn', 'stagedCount']) put(id);
    const [mon, tue] = [row({ date: '2026-12-07' }), row({ date: '2026-12-08' })]; grid([mon, tue]);
    const seen = (/** @type {() => void} */ act) => { act(); updateSaveBtn(); return cleared; };
    assert.equal(seen(() => { for (const r of [mon, tue]) r.classList.add('row-error'); }), 0, 'as a refused Save leaves them');
    assert.equal(seen(() => mon.classList.remove('row-error')), 0);
    assert.equal(seen(() => { tue.replaceWith(row({ date: '2026-12-08' })); }), 1, 'drawn afresh by the page’s own write: left up, it said a day no longer there was too long');
    assert.equal(seen(() => {}), 1);
    initWeekEditor({ canPickMember: true, markChanged: () => { _changed.push(1); }, memberDateMap, onSending: s => sent.push(s) });
});

test('the line beside Save is written when what it says changes, and not again at every keystroke, which a screen reader would hear', () => {
    for (const id of ['saveBtn', 'stagedBar', 'stagedCount', 'saveBtnHint']) put(id);
    put('fieldMember').value = 'G. Miller';
    const line = put('gridPreview'); let writes = 0, html = '';
    Object.defineProperty(line, 'innerHTML', { get: () => html, set: v => { html = v; writes++; }, configurable: true });
    const staged = row({ type: 'sick', date: '2026-12-08' }), says = (/** @type {HTMLElement[]} */ rows) => { writes = 0; grid(rows); updateSaveBtn(); updateSaveBtn(); return writes; };
    assert.deepEqual([says([staged]), says([staged]), says([row()]), says([staged])], [1, 0, 1, 1], 'staged, the same, nothing staged, and staged again');
});

test('a day still being filled in is not read out at each digit, in either place; one that can be saved, or needs something, is', () => {
    for (const id of ['saveBtn', 'stagedCount', 'saveBtnHint']) put(id);
    put('fieldMember').value = 'G. Miller';
    const live = ['gridPreview', 'stagedBar'].map(id => { const el = put(id), at = { now: '' }; el.setAttribute = (k, v) => { if (k === 'aria-live') at.now = v; }; return at; });
    const says = (/** @type {string[]} */ stops, /** @type {boolean} */ needsYou) => { _stops = stops; _needsYou = needsYou; grid([row({ type: 'rdw', date: '2026-12-08' })]); updateSaveBtn(); return live.map(l => l.now).join(); };
    const doc = /** @type {any} */ (globalThis.document), was = doc.activeElement, inBox = { matches: (/** @type {string} */ s) => s.includes('.day-start') && s.includes('.day-end') };
    try {
        doc.activeElement = inBox;
        assert.deepEqual([says(['2026-12-08'], false), says([], false), says(['2026-12-08'], true)], ['off,off', 'polite,polite', 'polite,polite']);
        doc.activeElement = { matches: () => false };
        assert.equal(says(['2026-12-08'], false), 'polite,polite', 'another day changed meanwhile, by its pill');
    } finally { _stops = []; _needsYou = false; doc.activeElement = was; }
});

describe('staged work is noticed in BOTH directions', () => {
    test('a prefilled row that has been UN-TICKED is staged — the half that shipped wrong', () => {
        // The expensive direction and the quiet one (the header's first rule): a refresh that does not
        // see the removal repaints the row back, and the removal is gone with the dirty flag still set.
        grid([row({ existingId: 'ov1' })]);
        assert.equal(_hasStagedEdits(), true,
            'a prefilled row with its type removed is a staged DELETION, not an empty row');
    });

    test('a clean week is not staged, and a week with one dirty row among clean ones is', () => {
        grid([row(), row({ type: 'shift', existingId: 'ov1', prefilled: true }), row()]);
        assert.equal(_hasStagedEdits(), false);
        grid([row(), row({ type: 'shift', existingId: 'ov1', prefilled: true }), row({ type: 'rdw' })]);
        assert.equal(_hasStagedEdits(), true);
    });

    test('no grid on the page answers false rather than throwing', () => {
        assert.equal(_hasStagedEdits(), false);
    });
});

describe('the Save button counts the same rows _hasStagedEdits does', () => {
    // `_hasStagedEdits` and `updateSaveBtn` must count the same rows. Two functions that must
    // agree, in one file, with nothing else checking that they do — and a divergence is
    // invisible: the Save button would enable over work the refresh guard does not protect, or the
    // guard would hold a week whose Save is greyed out.
    function saveEnabledFor(rows) {
        grid(rows);
        put('saveBtn');
        put('stagedBar');
        put('stagedCount');
        put('gridPreview');
        put('saveBtnHint');
        const fm = put('fieldMember'); fm.value = 'G. Miller';
        updateSaveBtn();
        return !byId.get('saveBtn').disabled;
    }

    const CASES = [
        ['nothing staged',            [row(), row()]],
        ['one staged change',         [row({ type: 'rdw' })]],
        ['one staged removal',        [row({ existingId: 'ov1' })]],
        ['an untouched prefill',      [row({ type: 'shift', existingId: 'ov1', prefilled: true })]],
        ['a change and a removal',    [row({ type: 'rdw' }), row({ existingId: 'ov1' })]],
    ];

    for (const [label, rows] of CASES) {
        test(`${label}: Save and the refresh guard agree`, () => {
            const enabled = saveEnabledFor(rows);
            grid(rows);
            assert.equal(enabled, _hasStagedEdits(),
                'the Save button and the refresh guard disagree about whether this week holds '
                + 'unsaved work — one of them is about to discard it or block on nothing');
        });
    }

    test('the plan is asked with every record held, each delete\'s copies, whose days they are and whether the reader may override', () => {
        const as = (/** @type {any} */ o) => initWeekEditor({ canPickMember: true, markChanged: () => { _changed.push(1); }, memberDateMap, onSending: s => sent.push(s), ...o });
        as({ canPickMember: false, mayOverride: () => true });
        try { saveEnabledFor([row({ type: 'rdw' })]); } finally { as({}); }
        assert.deepEqual([_askedWith.overrides, _askedWith.withCopies(['a']), _askedWith.whose, _askedWith.mayOverride], [EVERY_RECORD, ['a', 'a-older'], 'your', true]);
        saveEnabledFor([row({ type: 'rdw' })]);
        assert.deepEqual([_askedWith.whose, _askedWith.mayOverride], ['their', false], 'and nobody may unless the page says so');
    });

    // Review, 2 Jan 2027: a read landing wiped "6 days set below…" before it was read, and told a save going through that its own day had changed.
    test('when only the saved records change, the line is brought up to date, the bulk bar\'s note stays, and a week held for its save is left alone', () => {
        const note = put('bulkFeedback'), line = () => byId.get('gridPreview').innerHTML;
        const now = (/** @type {string} */ words) => { _previewLines = new Map([['2026-12-01', words]]); updateSaveBtn({ recordsOnly: true }); };
        try {
            saveEnabledFor([row({ type: 'rdw' })]);
            note.textContent = '6 days set below, not saved yet.';
            now('first');
            assert.match(line(), /first/);
            assert.equal(note.textContent, '6 days set below, not saved yet.');
            setSaveInFlight(true, { grid: true });
            now('second');
            assert.match(line(), /first/, 'the save is going through: its own record landing is not news');
            setSaveInFlight(false);
            assert.match(line(), /second/, 'and it is counted when that ends');
            updateSaveBtn();
            assert.equal(note.textContent, '', 'CONTROL: an edit does clear the note');
        } finally { setSaveInFlight(false); _previewLines = new Map(); byId.delete('bulkFeedback'); }
    });

    test('the preview wears orange while something is to be put right, and only then', () => {
        const orange = () => byId.get('gridPreview').classList.contains('needs-you');
        _needsYou = true;
        try { saveEnabledFor([row({ type: 'rdw' })]); assert.equal(orange(), true); } finally { _needsYou = false; }
        saveEnabledFor([row({ type: 'rdw' })]);
        assert.equal(orange(), false);
    });

    test('the staged bar states both halves separately', () => {
        saveEnabledFor([row({ type: 'rdw' }), row({ type: 'shift' }), row({ existingId: 'ov1' })]);
        assert.equal(byId.get('stagedCount').textContent, '2\u00a0days,\n1\u00a0to\u00a0remove');
        assert.equal(byId.get('stagedBar').hidden, false);
    });

    test('the preview lists each day under its sentence in markup that nests validly', () => {
        // A <ul> inside a <span> is invalid HTML (a phrasing element may not hold a list), and a parser is free to
        // repair it by moving the list out of the sentence. The sentence's wrapper must be one that may hold it.
        _previewLines = new Map([['2026-12-01', '06:20–14:20 → Annual Leave']]);
        try { saveEnabledFor([row({ type: 'annual_leave' })]); } finally { _previewLines = new Map(); }
        const html = byId.get('gridPreview').innerHTML;
        // Each date and pair of times in its `.keep-whole` span (admin-period-dates.js, 29 Nov 2026), so read the words.
        assert.match(html, /<ul class="grid-preview-days" role="list"><li>.*<\/li><\/ul>/);
        assert.match(html.replace(/<\/?span[^>]*>/g, ''), /<li>1 December 2026: 06:20–14:20 →\u00a0Annual Leave<\/li>/);
        const PHRASING = new Set(['span', 'strong', 'em', 'b', 'i', 'a', 'label']);
        const open = [];
        for (const [, close, tag] of html.matchAll(/<(\/?)([a-z]+)[^>]*>/g)) {
            if (close) { assert.equal(open.pop(), tag, `</${tag}> closes the element it opened`); continue; }
            if (['ul', 'li', 'div', 'p'].includes(tag)) {
                const inside = open.filter(t => PHRASING.has(t));
                assert.deepEqual(inside, [], `<${tag}> inside <${inside.join('><')}> is invalid HTML`);
            }
            open.push(tag);
        }
        assert.deepEqual(open, [], 'every element the preview opens is closed');
    });

    // THE COUNT IS THE SAVE'S PLAN, not the staged rows: one day of leave on a rest day, not ticked to use a leave day,
    // said "You're about to change 1 day" over a receipt saying "Nothing to record".
    test('a staged day the save leaves alone is not counted as a change, and the line says nothing will be recorded', () => {
        _previewLines = new Map([['2026-12-02', 'rest day — no leave needed, nothing to record']]);
        _leftAlone = ['2026-12-02'];
        try { saveEnabledFor([row({ type: 'annual_leave' })]); } finally { _previewLines = new Map(); _leftAlone = []; }
        const html = byId.get('gridPreview').innerHTML;
        assert.match(html, /Nothing will be recorded for <strong>G\.\sMiller<\/strong>:/);
        assert.doesNotMatch(html, /about to change/);
        assert.match(html, /rest day — no leave needed, nothing to record/);
        // …and beside a day it does write, only that day is counted.
        _previewLines = new Map([['2026-12-02', 'rest day — no leave needed, nothing to record']]);
        _leftAlone = ['2026-12-02'];
        try { saveEnabledFor([row({ type: 'annual_leave' }), row({ type: 'rdw' })]); } finally { _previewLines = new Map(); _leftAlone = []; }
        assert.match(byId.get('gridPreview').innerHTML, /You’re about to change <strong>1\sday<\/strong> for/);
    });

    // THE BAR MAY NOT CONTRADICT THE PREVIEW (28 Nov 2026): "Unsaved: 3 days" sat under "You're about to change
    // 2 days". The bar still counts the answered day — it is an unsaved choice — and says how many are recorded.
    test('the Unsaved bar counts a day the save leaves alone, and says how many days are recorded', () => {
        _leftAlone = ['2026-12-02'];
        try { saveEnabledFor([row({ type: 'annual_leave' }), row({ type: 'rdw' }), row({ type: 'shift' }), row({ existingId: 'ov1' })]); }
        finally { _leftAlone = []; }
        assert.equal(byId.get('stagedCount').textContent, '3\u00a0days\n(2 to record),\n1\u00a0to\u00a0remove');
        assert.match(byId.get('gridPreview').innerHTML, /change <strong>2\sdays<\/strong>/, 'the preview counts the same two');
        _leftAlone = ['2026-12-02'];
        try { saveEnabledFor([row({ type: 'annual_leave' })]); } finally { _leftAlone = []; }
        assert.equal(byId.get('stagedCount').textContent, '1\u00a0day\n(nothing to record)');
    });

    // A DAY SAVE WILL REFUSE IS NOT A CHANGE IT MAKES: leave on a rest day whose warning is not accepted said
    // "You're about to change 2 days" over a Save that then refused one of them.
    test('a rest day waiting for “Use a leave day” holds the whole week, and the count says it waits', () => {
        _waiting = ['2026-12-05'];
        try { saveEnabledFor([row({ type: 'annual_leave' }), row({ type: 'rdw' })]); } finally { _waiting = []; }
        assert.match(byId.get('gridPreview').innerHTML, /Nothing will be recorded for <strong>G\.\sMiller<\/strong> \(1 waiting for “Use a leave day”\)\./, 'Save refuses the week beside it too');
        assert.equal(byId.get('stagedCount').textContent, '2\u00a0days,\n1 to answer');
        _waiting = ['2026-12-05'];
        try { saveEnabledFor([row({ type: 'annual_leave' })]); } finally { _waiting = []; }
        assert.match(byId.get('gridPreview').innerHTML, /Nothing will be recorded for <strong>G\.\sMiller<\/strong> \(1 waiting/);
        assert.equal(byId.get('stagedCount').textContent, '1\u00a0day\nneeds an answer');
    });

    test('with nothing staged the bar is hidden, and with no days on screen nobody is told to tick one', () => {
        saveEnabledFor([row(), row()]);
        assert.equal(byId.get('stagedBar').hidden, true);
        assert.equal(byId.get('saveBtnHint').textContent, '');
    });
});

// AN UNREAD WEEK IS NOT AN EMPTY WEEK

describe('a member whose saved changes have not arrived', () => {
    function renderFor(name, dateStr = '2026-09-07') {
        put('weekGrid');
        put('bulkBar');
        put('saveBtn');
        put('weekNavLabel');
        const fm = put('fieldMember'); fm.value = name;
        const fd = put('fieldDate');   fd.value = dateStr;
        renderWeekGrid();
        return byId.get('weekGrid');
    }

    const MEMBER = teamMembers.find(m => !m.hidden).name;

    test('the Unsaved bar and the "about to change" line go with the rows they counted', () => {
        // A member switch with Discard drew the loading (or, on a dropped read, the failed) state under
        // a bar still reading "Unsaved: 1 day" — whose Save did nothing — and a line naming the member left.
        for (const [label, failed, name] of [['loading', false, MEMBER], ['failed', true, MEMBER], ['no member', false, '']]) {
            _authority = false;
            _failed    = failed;
            const bar = put('stagedBar'); bar.hidden = false;
            put('stagedCount').textContent = '1 day';
            const preview = put('gridPreview'); preview.hidden = false;
            preview.textContent = "You're about to change 1 day for the previous member.";
            put('saveBtnHint');
            renderFor(name);
            assert.equal(bar.hidden, true, `${label}: an Unsaved bar over a week with nothing staged`);
            assert.equal(preview.hidden, true, `${label}: a line naming somebody else`);
        }
    });

    test('a name the roster no longer has is SAID, never an empty card with no words (audit, 16 Dec 2026)', () => {
        const g = renderFor('Nobody On The Roster');
        assert.match(g.innerHTML, /<div class="week-empty">This person isn’t on the roster any more\. Choose another name above\.<\/div>/);
        assert.equal(byId.get('bulkBar').style.display, 'none');
    });

    test('the hint says to tick a day once there are days to tick, and not over a week still loading', () => {
        for (const [read, words] of [[true, 'Tick a day and choose its type, then save'], [false, '']]) {
            _authority = read; _failed = false;
            for (const id of ['stagedBar', 'stagedCount', 'gridPreview', 'saveBtnHint']) put(id);
            renderFor(MEMBER);
            assert.equal(byId.get('saveBtnHint').textContent, words);
        }
    });

    test('draws a LOADING state, never seven blank base-roster days', () => {
        _authority = false;
        const g = renderFor(MEMBER);
        assert.match(g.innerHTML, /Loading this person’s saved changes|Loading this person's saved changes/,
            'an unread member must say so — base-roster days with no overrides on them are '
            + 'indistinguishable from a week with nothing recorded');
        assert.equal(g.children.length, 0, 'no week panel may be built over an unread slice');
        assert.equal(byId.get('saveBtn').disabled, true, 'saving into an unread week is refused');
        // The many-days panel keeps its place while the week loads, so nothing jumps when it arrives (the speed audit,
        // 10 Dec 2026: a layout shift of 0.55) — but it cannot be used until the week is in.
        assert.equal(byId.get('bulkBar').style.display, 'block', 'the panel holds its place while the week loads');
        assert.equal(byId.get('bulkBar').inert, true, 'and is inert: there is no week to act on yet');
    });

    test('a FAILED load says so and offers a retry — waiting is not the same as stuck', () => {
        _authority = false;
        _failed    = true;
        const g = renderFor(MEMBER);
        assert.doesNotMatch(g.innerHTML, /Loading/,
            '"Loading…" over a load that has stopped leaves the admin waiting instead of acting');
        assert.match(g.innerHTML, /Couldn’t load|Couldn't load/);
        assert.match(g.innerHTML, /role="alert"/, 'a stopped load is an alert, not a status');
        assert.match(g.innerHTML, /Try again/);
        assert.equal(byId.get('bulkBar').style.display, 'none', 'a stopped load has no week to act on, so no panel');
        // Offline by the READ's own answer (`loadFailedFor`), as the list says it, never by the browser's word for it.
        _failed = /** @type {any} */ ('offline');
        assert.match(renderFor(MEMBER).innerHTML, /You’re offline — this person’s saved changes can’t be checked until you reconnect\./);
    });

    test('its Retry reads THAT member, never "everybody" again (whole-app check, Nov 2026)', () => {
        // Left to the store's default, a session that had made a capped "All staff" read retried the capped
        // collection, which never covers the member: the same failure, redrawn for ever.
        _authority = false;
        _failed    = true;
        /** @type {Record<string, Function>} */ const on = {};
        const link = put('retryWeekLink');
        link.addEventListener = (/** @type {string} */ t, /** @type {Function} */ fn) => { on[t] = fn; };
        renderFor(MEMBER);
        on.click();
        assert.deepEqual(_loadCalls, [[{ everyone: false, member: MEMBER }]]);
    });

    test('once the slice has arrived the week is built', () => {
        // Guard on the guard: without this, a render that silently did nothing would satisfy both
        // cases above.
        _authority = true;
        const g = renderFor(MEMBER);
        assert.equal(g.children.length, 1, 'the week panel is appended');
        assert.equal(g.children[0].children.length, 8, 'a header plus seven day rows');
        assert.equal(byId.get('bulkBar').style.display, 'block');
    });

    test('no member selected is its own state, and does not claim to be loading', () => {
        const g = renderFor('');
        assert.match(g.innerHTML, /Choose a name and a week above/);
        assert.doesNotMatch(g.innerHTML, /Loading/);
    });

    test('a member who cannot pick one, with none selected, is a leaver still signed in — told so, never "Select a date"', () => {
        // admin-app.js clears a leaver's selects; the week said "Select a date above" with a date showing.
        const deps = { showSuccess: () => {}, markChanged: () => { _changed.push(1); }, memberDateMap };
        initWeekEditor({ ...deps, canPickMember: false });
        try {
            const g = renderFor('');
            assert.match(g.innerHTML, /Your account is no longer on the roster — please contact the admin\./);
            assert.doesNotMatch(g.innerHTML, /Select a date above/);
        } finally {
            initWeekEditor({ ...deps, canPickMember: true });
        }
    });
});

// THE BASE COLUMN STATES THE TIME

describe('the "Base roster" column says what the day WAS', () => {
    /** Builds the real grid for the week containing `dateStr` and returns its seven rows. */
    function buildWeek(memberName, dateStr) {
        const fm = put('fieldMember'); fm.value = memberName;
        const container = makeEl();
        buildWeekGridInto(container, dateStr);
        return container.children;
    }

    /** A worked day in the next few weeks for a member who actually works timed shifts. */
    function findWorkedDay() {
        for (const m of teamMembers) {
            if (m.hidden) continue;
            for (let i = 0; i < 60; i++) {
                const d = new Date(2026, 8, 7 + i);
                const shift = getBaseShift(m, d);
                if (typeof shift === 'string' && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(shift)) {
                    return { member: m, date: formatISO(d), shift };
                }
            }
        }
        return null;
    }

    test('a worked day shows its TIMES, not "Early" or "Late"', () => {
        const found = findWorkedDay();
        assert.ok(found, 'precondition: somebody on the roster works a timed shift in the sample window');
        const rows = buildWeek(found.member.name, found.date);
        // THE ROW FOR THAT DATE, not the first col-base in the week. The first cut asserted over
        // the whole week's markup and matched Sunday's rest badge, so removing `showTime` from the
        // real template left it green — the mutation this test exists for. A rest day has no time
        // to lose, which is exactly why it cannot stand in for a worked one.
        const row = rows.find(r => r.dataset.date === found.date);
        assert.ok(row, `no row was built for ${found.date}`);
        const baseCol = row.innerHTML.match(/<div class="col-base">[^]*?<\/div>/);
        assert.ok(baseCol, 'the base column was not rendered at all — the harness, not the rule, is wrong');
        assert.ok(baseCol[0].includes(found.shift),
            `the base column must state ${found.shift} for ${found.member.name} on ${found.date}. `
            + 'A classification ("Early") is not the fact a manager is checking against the paper roster');
        // The VISIBLE text only. The correct badge names the kind in its aria-label on purpose
        // ("Early shift, 08:00 to 16:30") so a screen reader loses nothing — it is the printed
        // body that must be the time, and matching the raw markup fails on the label instead.
        const visible = baseCol[0].replace(/<span class="visually-hidden">[^<]*<\/span>/g, '');
        assert.doesNotMatch(visible, /Early|Late|Night/,
            'the base column PRINTS no shift kind — the badge is asked for showTime');
        assert.match(baseCol[0], /<span class="visually-hidden">(Early|Late|Night) shift, /,
            'the kind must still be SAID, in hidden words: dropped, or put in a name on a plain span, it is lost');
    });

    test('a training day\'s RDW warning names the day in words, never the raw code (6 Nov 2026 review)', () => {
        // M. Caexample's base is a bare TRG Mon–Fri (fixed pattern 3). Ticking RDW on an Other
        // day there showed "Originally rostered TRG this day".
        const MON = '2026-10-05';
        assert.equal(getBaseShift(teamMembers.find(m => m.name === 'M. Caexample'), new Date(MON + 'T12:00:00')), 'TRG',
            'premise: a training day on her base roster');
        const row = buildWeek('M. Caexample', MON).find(r => r.dataset.date === MON);
        assert.ok(row, `no row was built for ${MON}`);
        assert.match(row.innerHTML, /Originally rostered Training this day/);
        assert.doesNotMatch(row.innerHTML, /rostered TRG/);
        assert.equal(rosteredWords('MEET 10:00-14:00'), 'Meeting 10:00-14:00');
        assert.equal(rosteredWords('06:20-13:45'), '06:20-13:45', 'a time is already words');
        assert.equal(rosteredWords('SPARE'), 'Spare', 'a spare week reads as the grid\'s badge says it (7 Nov 2026)');
    });

    // "Base roster" is the owner's name for the usual pattern (staff-copy.md: "never rename it"). Ask Gareth first.
    test('the week\'s heading calls the usual pattern "Base roster" (the owner\'s word)', () => {
        const found = findWorkedDay();
        const [header] = buildWeek(found.member.name, found.date);
        assert.equal(header.className, 'week-grid-header', 'premise: the heading comes first');
        assert.match(header.innerHTML, /<div class="hdr-base">Base roster<\/div>/);
    });

    test('the header, then seven rows in date order, each carrying its own ISO date', () => {
        const found = findWorkedDay();
        const rows  = buildWeek(found.member.name, found.date);
        assert.equal(rows.length, 8);
        assert.equal(rows[0].className, 'week-grid-header');
        const dates = rows.slice(1).map(r => r.dataset.date);
        assert.equal(dates.length, 7);
        assert.deepEqual(dates, [...dates].sort(), 'the seven days run Sunday to Saturday in order');
        assert.equal(new Date(dates[0] + 'T12:00:00').getDay(), 0, 'the week starts on a Sunday');
    });

    test('every Sunday row carries the reason its pills are unavailable, in words', () => {
        // v23.50 moved this out of a `title`, which no phone ever showed. It is the only thing on
        // the row explaining why its pills are grey.
        const found = findWorkedDay();
        const rows  = buildWeek(found.member.name, found.date).slice(1);
        const sunday = rows.find(r => new Date(r.dataset.date + 'T12:00:00').getDay() === 0);
        assert.ok(sunday, 'the week must contain a Sunday');
        assert.match(sunday.innerHTML, /sunday-note/);
        assert.match(sunday.innerHTML, /isn’t a contracted day|isn't a contracted day/);
        const monday = rows.find(r => new Date(r.dataset.date + 'T12:00:00').getDay() === 1);
        assert.doesNotMatch(monday.innerHTML, /sunday-note/, 'only Sunday rows carry it');
    });

    test('a Christmas day the member was due to work says so on the row (v25.37)', () => {
        // The row's note says this member is on leave there, and that there is nothing to record. The
        // Base roster column says the same since 18 Nov 2026 (the test below); the note says why.
        // Q. Dueexample's pattern has a late turn on both days in 2026.
        const rows = buildWeek('Q. Dueexample', '2026-12-25').slice(1);
        const row = (/** @type {string} */ d) => rows.find(r => r.dataset.date === d);
        assert.match(row('2026-12-25').innerHTML,
            /class="christmas-note">Christmas Day: due at work, so on annual leave that is never counted — nothing to record</);
        assert.match(row('2026-12-26').innerHTML, /class="christmas-note">Boxing Day: /);
        assert.doesNotMatch(row('2026-12-24').innerHTML, /christmas-note/, 'an ordinary day says nothing');
        // Before 2026 the days are rest days like any other, and the row says nothing about leave…
        const old = buildWeek('Q. Dueexample', '2025-12-25').slice(1);
        assert.ok(old.every(r => !/class="christmas-note">(Christmas Day|Boxing Day):/.test(r.innerHTML)));
        // …while Boxing Day refuses an Other day in every year (owner, Jul 2026), and says so.
        assert.match(old.find(r => r.dataset.date === '2025-12-26').innerHTML, /Boxing Day can’t be an Other day/);
    });

    // THE COLUMN SHOWS THE CHRISTMAS LEAVE THE CALENDAR SHOWS (owner, 18 Nov 2026: "This doesn't make
    // sense"). It drew the rest day `getBaseShift` makes both days for everybody, so a member due at work
    // read REST here beside a Calendar reading AL — and on a phone the note that reconciled them is hidden
    // until the row is ticked. Only the badge changed: the rules under it still read the closure's rest
    // day, so work there is RDW, and the two hints that speak of it now name the closure, not a rest day.
    test('a Christmas day the member was due to work shows as AL in the Base roster column, as on the Calendar', () => {
        const col = (/** @type {any} */ r) => r.innerHTML.match(/<div class="col-base">[^]*?<\/div>/)?.[0];
        const shows = (/** @type {string} */ v) => `<div class="col-base">${getShiftBadge(v, { showTime: true })}</div>`;
        const member = teamMembers.find(m => m.name === 'Q. Dueexample');
        const rows = buildWeek('Q. Dueexample', '2026-12-25').slice(1);
        const row = (/** @type {string} */ d) => rows.find(r => r.dataset.date === d);
        for (const d of ['2026-12-25', '2026-12-26']) {
            assert.equal(col(row(d)), shows('AL'), `${d}: the leave the Calendar shows, not the closure's rest day`);
            assert.equal(row(d).dataset.baseIsRd, '1', `${d}: the rules still read the rest day — work there is RDW`);
        }
        assert.match(row('2026-12-25').innerHTML,
            /<div class="col-rd-hint" hidden>The station is closed on Christmas Day — use <strong>RDW<\/strong> if this day was worked<\/div>/);
        assert.match(row('2026-12-26').innerHTML, /The station is closed on Boxing Day — use <strong>RDW<\/strong>/);
        assert.match(row('2026-12-25').innerHTML, /Always ticked here: the station is closed on Christmas Day, so this day is paid as Rest Day Working/);
        assert.doesNotMatch(row('2026-12-25').innerHTML, /On their roster this is a rest day|it’s a rest day on their base roster/,
            'no hint calls the day a rest day beside an AL badge');
        // An ordinary day keeps its own base shift, and the rest-day words where it has them.
        assert.equal(col(row('2026-12-24')), shows(getBaseShift(member, new Date(2026, 11, 24))));
        // Before 2026 there was no Christmas leave: both days are the rest day they always were.
        const old = buildWeek('Q. Dueexample', '2025-12-25').slice(1);
        for (const d of ['2025-12-25', '2025-12-26']) {
            const r = old.find(x => x.dataset.date === d);
            assert.equal(col(r), shows('RD'), `${d}: before Christmas leave, the closure's rest day`);
            assert.match(r.innerHTML, /On their roster this is a rest day — if they worked it, choose <strong>RDW<\/strong> \(Rest Day Working\)/);
        }
    });

    // WHOSE ROSTER: a manager reads "their roster", a member booking for themselves "your roster" — the warning
    // is about the reader's own roster there, and "their base roster" over their own week reads as somebody else's.
    // The warning has ONE answer, "Use a leave day" (owner, 30 Nov 2026): no "No" button to press.
    test('the rest-day words speak to the reader: "their" for a manager, "your" for a member booking for themselves', () => {
        const rest = (/** @type {any[]} */ rows) => rows.find(r => r.dataset.baseIsRd === '1' && r.dataset.date !== '2026-12-25' && r.dataset.date !== '2026-12-26');
        const mgr = rest(buildWeek('Q. Dueexample', '2027-01-13').slice(1));
        assert.match(mgr.innerHTML, /<span class="al-swap-q">This is a rest day on their base roster\. Leave here uses a leave day\.<\/span>/);
        assert.match(mgr.innerHTML, /<span class="al-swap-opts"><button type="button" class="al-swap-btn" data-swap="yes" aria-pressed="false">Use a leave day<\/button><\/span>/);
        assert.doesNotMatch(mgr.innerHTML, /swapped|nothing recorded|data-swap="no"/, 'the retired question is gone');
        assert.match(mgr.innerHTML, /Pay as Rest Day Working \(RDW\)<\/label>/);
        assert.match(mgr.innerHTML, /Always ticked here: it’s a rest day on their base roster, so this day is paid as Rest Day Working/);
        assert.match(mgr.innerHTML, /24-hour clock · up to 12 hours/);
        initWeekEditor({ canPickMember: false, markChanged: () => {}, memberDateMap });
        try {
            const self = rest(buildWeek('Q. Dueexample', '2027-01-13').slice(1));
            assert.match(self.innerHTML, /This is a rest day on your base roster\. Leave here uses a leave day\./);
            assert.match(self.innerHTML, /On your roster this is a rest day — if you worked it, choose <strong>RDW<\/strong>/);
            assert.match(self.innerHTML, /it’s a rest day on your base roster/);
            assert.doesNotMatch(self.innerHTML, /their roster|their base roster/);
        } finally {
            initWeekEditor({ canPickMember: true, markChanged: () => { _changed.push(1); }, memberDateMap, onSending: s => sent.push(s) });
        }
    });

    test('a member who was NOT due at work on Christmas Day keeps the rest day in the column', () => {
        // The badge follows the LEAVE, not the date: a member whose pattern rests that day has no Christmas
        // leave there, so the column and the Calendar both show the rest day, and the hint says so.
        const resting = teamMembers.find(m => !m.hidden && !m.managerOnly && !isChristmasLeaveDay(m, new Date(2026, 11, 25)));
        assert.ok(resting, 'premise: somebody on the roster rests on Christmas Day 2026 by pattern');
        const xmas = buildWeek(resting.name, '2026-12-25').slice(1).find(r => r.dataset.date === '2026-12-25');
        assert.ok(xmas.innerHTML.includes(`<div class="col-base">${getShiftBadge('RD', { showTime: true })}</div>`));
        assert.match(xmas.innerHTML, /On their roster this is a rest day — if they worked it, choose <strong>RDW<\/strong> \(Rest Day Working\)/);
    });

    // Leave saved over a rest day the pattern does not have names the pattern's day as the Base roster column does.
    // Every day that was not a time read "Spare day" — the training pattern's Training days included (5 Dec 2026).
    test('leave saved over a rest day names the pattern’s Training day, not a Spare day', () => {
        const caexample = teamMembers.find(m => m.name === 'M. Caexample');
        assert.equal(getBaseShift(caexample, new Date(2026, 8, 22)), 'TRG', 'premise: Tue 22 Sep 2026 is a Training day on her pattern');
        _dateMap = new Map([['2026-09-22', { memberName: 'M. Caexample', date: '2026-09-22', type: 'annual_leave', value: 'AL', replacedType: 'correction' }]]);
        try {
            const tue = buildWeek('M. Caexample', '2026-09-22').slice(1).find(r => r.dataset.date === '2026-09-22');
            assert.match(tue.innerHTML,
                /class="free-leave-note">This leave was saved over a rest day, not the Training day on the pattern, so it uses none of the allowance</);
        } finally { _dateMap = new Map(); }
    });

    test('the Sunday note expands Rest Day Working on first sight (5 Dec 2026)', () => {
        const sunday = buildWeek('Q. Dueexample', '2026-09-20').slice(1).find(r => r.dataset.date === '2026-09-20');
        assert.match(sunday.innerHTML, /class="sunday-note">Sunday isn’t a contracted day — work is recorded as Rest Day Working \(RDW\); leave/);
    });

    test('a worked Boxing Day names the NEXT year as the allowance its day in lieu goes into (15 Nov 2026)', () => {
        // The roster clerk: the day in lieu is valid for a year. A manager reading "added to the
        // allowance" under December 2026 would look for it in the 2026 figures, where it is not.
        _dateMap = new Map([['2026-12-26', { memberName: 'Q. Dueexample', date: '2026-12-26', type: 'rdw', value: '13:30-21:00' }]]);
        try {
            const rows = buildWeek('Q. Dueexample', '2026-12-26').slice(1);
            assert.match(rows.find(r => r.dataset.date === '2026-12-26').innerHTML,
                /class="christmas-note">Working Boxing Day when due at work earns one day of leave in lieu: an extra day of annual leave\. It can be taken from 27 December\. If leave later in December 2026 goes over that year’s allowance, the extra day covers it; otherwise it is added to the 2027 allowance\.</);
        } finally { _dateMap = new Map(); }
    });

    test('a row holding Rest Day Working is stamped with its hours, the "before" of the line beside Save', () => {
        // The before → after line reads `data-now-shows`; stamped from the resolver's bare 'RDW' it said "RDW" where
        // the Calendar draws the hours.
        _dateMap = new Map([['2026-12-26', { memberName: 'Q. Dueexample', date: '2026-12-26', type: 'rdw', value: '13:30-21:00' }]]);
        try {
            const rows = buildWeek('Q. Dueexample', '2026-12-26').slice(1);
            assert.equal(rows.find(r => r.dataset.date === '2026-12-26').dataset.nowShows, 'RDW 13:30-21:00');
        } finally { _dateMap = new Map(); }
    });
});

// THE ROW'S OWN STATE — every path that turns a row on or off (review A6, A18, A9)

const { _activateRow, _deactivateRow, prefillRow } = await import('../admin-week-row-state.js');
const { sendingDays, keepSending, sendAlone, isSaveInFlight } = await import('../admin-week-editor.js');

/** A row as the bulk path meets it: the row-state module is handed the row alone, and finds its controls itself. */
function liveRow(state) {
    const { r, swapBox, startEl: start, endEl: end } = draftRow(state);
    return { r, swapBox, start, end };
}

describe('the rest-day warning ("Use a leave day") follows the row on every path (review A6)', () => {
    test('BULK-applied leave on a warned rest day shows the warning — Save refuses until it is accepted', () => {
        const { r, swapBox } = liveRow({ alSwapAsk: '1' });
        _activateRow(r, null, [], null, null, 'annual_leave');   // the bulk path calls exactly this
        assert.equal(swapBox.hidden, false);
    });

    test('another type, or a day not warned about, hides it and CLEARS the acceptance', () => {
        const { r, swapBox } = liveRow({ alSwapAsk: '1' });
        _activateRow(r, null, [], null, null, 'annual_leave');
        r.dataset.alSwap = 'yes';
        _activateRow(r, null, [], null, null, 'shift');
        assert.equal(swapBox.hidden, true);
        assert.equal(r.dataset.alSwap, undefined, 'a stale "Use a leave day" would charge the next pick');
        const plain = liveRow({ alSwapAsk: '' });
        _activateRow(plain.r, null, [], null, null, 'annual_leave');
        assert.equal(plain.swapBox.hidden, true);
    });

    test('un-selecting the row (pill, checkbox, bulk deselect) hides it and clears the acceptance', () => {
        const { r, swapBox } = liveRow({ alSwapAsk: '1' });
        _activateRow(r, null, [], null, null, 'annual_leave');
        r.dataset.alSwap = 'yes';   // accepted: the only answer the page can set
        _deactivateRow(r, null, [], null, null);
        assert.equal(swapBox.hidden, true);
        assert.equal(r.dataset.alSwap, undefined);
    });

    test('a saved, untouched row is not being booked, so it is not warned', () => {
        const { r, swapBox } = liveRow({ alSwapAsk: '1' });
        r.classList.add('prefilled-existing');
        _activateRow(r, null, [], null, null, 'annual_leave');
        assert.equal(swapBox.hidden, true);
    });
});

test('the usual hours\' mark goes when the row is turned off, so times put in afterwards are not taken for them (27 Dec 2026)', () => {
    const { r, start, end } = liveRow({ existingId: 'ov1' });
    r.dataset.timesFromBase = '1';
    prefillRow(r, { id: 'ov1', date: '2026-12-08', type: 'shift', value: '09:00-17:00' });   // unticked: back to its saved shift
    assert.deepEqual([start.value, end.value], ['09:00', '17:00']);
    assert.equal(r.dataset.timesFromBase, undefined, 'picking Other then dropped the saved shift\'s own hours unsaid');
});

test('re-selecting Other with the Spare chip still on keeps the row in Spare mode (review A18)', () => {
    const { r } = liveRow({ spareChipOn: true });
    _activateRow(r, null, [], null, null, 'shift');
    _activateRow(r, null, [], null, null, 'other');
    assert.ok(r.classList.contains('other-spare'), 'times and the RDW tick stay hidden — it saves as Spare');
});

// What the discard question then says and holds: admin-discard-question.test.mjs.
test('a save going out and coming back is told, and whether it is the week\'s own (review A9; 27 Dec 2026)', () => {
    grid([]);
    put('saveBtn', makeEl('button'));
    setSaveInFlight(true, { grid: true });
    assert.deepEqual(sent.at(-1), { saving: true, week: true });
    setSaveInFlight(false);
    // A booking or a delete landing leaves the staged days staged, so nothing moves on by itself.
    setSaveInFlight(true);
    assert.deepEqual(sent.at(-1), { saving: true, week: false });
    setSaveInFlight(false);
    assert.deepEqual(sent.at(-1), { saving: false, week: false });
});

// ONE WRITE AT A TIME ON THIS PAGE (27 Dec 2026): a delete could go under the save that was replacing the same day.
test('sendAlone refuses while another write is out, sends nothing, and says so; and always lets go', async () => {
    grid([]);
    put('saveBtn', makeEl('button'));
    let sent = 0;
    const write = async () => { sent++; assert.equal(isSaveInFlight(), true, 'it holds the page while it sends'); return 'landed'; };
    setSaveInFlight(true);
    await assert.rejects(sendAlone(write), { line: 'Another change is still saving — try again when it has finished.' });
    assert.deepEqual([sent, isSaveInFlight()], [0, true], 'a refusal must not let go of the OTHER write’s hold');
    setSaveInFlight(false);
    assert.equal(await sendAlone(write), 'landed');
    assert.deepEqual([sent, isSaveInFlight()], [1, false]);
    await assert.rejects(sendAlone(async () => { throw new Error('refused'); }), /refused/);
    assert.equal(isSaveInFlight(), false, 'a write that failed held the page for good');
});

test('the week\'s own save holds the grid and the bulk bar still until it lands; a range booking does not', () => {
    const g = put('weekGrid');
    const bar = put('bulkBar');
    put('saveBtn', makeEl('button'));
    const hint = put('saveBtnHint');
    put('fieldMember').value = teamMembers.find(m => !m.hidden).name;
    put('fieldDate').value = '2026-09-07';
    renderWeekGrid();
    setSaveInFlight(true, { grid: true });
    assert.equal(g.inert, true, 'the week is redrawn when its save lands: a change made in the wait was thrown away');
    assert.equal(bar.inert, true, 'the bulk bar stages rows too');
    assert.match(hint.textContent, /once the save has finished/, 'a tap that does nothing says why');
    setSaveInFlight(false);
    assert.equal(g.inert, false);
    assert.equal(bar.inert, false);
    assert.doesNotMatch(hint.textContent, /once the save has finished/);
    // A range booking takes the same write lock, and leaves the week live: it never redraws over staged rows.
    setSaveInFlight(true);
    assert.equal(g.inert, false);
    assert.equal(bar.inert, false);
    setSaveInFlight(false);
    // …and a save ending does not wake the bar over a week still being read: there is nothing there to tick.
    _authority = false;
    renderWeekGrid();
    setSaveInFlight(true); setSaveInFlight(false);
    assert.equal(bar.inert, true, 'the bar came alive over a week that has no days');
});

test('what the week\'s own save sends is held while it is in flight, and only then (v25.97)', () => {
    grid([]);
    put('bulkBar');
    put('saveBtn', makeEl('button'));
    const sending = [{ member: 'G. Miller', date: '2026-12-08', type: 'sick', value: 'SICK' }];
    assert.equal(sendingDays(), null, 'nothing is sending between saves');
    setSaveInFlight(true, { grid: true, sending });
    assert.deepEqual(sendingDays(), sending, 'a draft kept now must carry what this save sends');
    setSaveInFlight(false);
    assert.equal(sendingDays(), null, 'a save that has settled sends nothing: a draft kept after it must not claim it');
    setSaveInFlight(true);   // a range booking: the same lock, and no week rows of its own
    assert.equal(sendingDays(), null);
    setSaveInFlight(false);
});

// Signed out mid-save, the save may still land; the draft kept next must go on saying what was sent, or the member's own
// saved change is offered back to them as somebody else's (Admin audit, 27 Dec 2026).
// No later save on this page can start, so Save pressed again must not let go of it (27 Dec 2026).
test('a save whose outcome is unknown goes on being what was sent, Save pressed again or not', () => {
    const sending = /** @type {any} */ ([{ member: 'Q. Example', date: '2026-10-05', type: 'shift', value: '07:00-15:00' }]);
    setSaveInFlight(true, { grid: true, sending });
    keepSending();
    setSaveInFlight(false); setSaveInFlight(false);   // the write's own `finally`, then the press's
    assert.deepEqual(sendingDays(), sending);
    setSaveInFlight(true, { grid: true, sending: [{ ...sending[0], value: '09:00-17:00' }] });   // the day edited, and refused as signed out
    setSaveInFlight(false);
    assert.deepEqual(sendingDays(), sending, 'what the refused press would have sent never left this device');
});

// A WEEK'S STAGED ROWS AS A KEPT DRAFT (iPhone audit, Nov 2026)
// iOS discards a hidden page and a swipe back asks nothing, so Admin keeps the staged rows when the
// page is hidden and offers them on the next load (unsaved-draft.js). What can go wrong silently is
// the round trip: a control the save reads that the draft drops, a row put back over a record that
// changed since, or a row the draft cannot take left half-changed — a phantom staged edit.

const { isStagedRow, readRowDraft, applyRowDraft, readWeekDraft, applyWeekDraft, unsavedWeekDraft, sendingEntries, keptWeekDraft } = await import('../admin-week-row-state.js');
const { keptRecord } = await import('../override-compare.js');

// `isStagedRow` is the one test of a staged row: `_hasStagedEdits` asks it of every row, so its four cases — a change and
// a removal staged, an untouched prefill and an empty row not — are the first describe block's, through the grid.

describe('a staged row read as draft data, and put back', () => {
    test('everything the save reads is read: type, times, the Other flavour and tick, the "Use a leave day" answer', () => {
        const shift = draftRow({ type: 'shift', start: '06:00', end: '14:00' });
        assert.deepEqual(readRowDraft(shift.r), { date: '2026-12-08', type: 'shift', start: '06:00', end: '14:00', flavour: '', rdw: false, swap: '' });
        const other = draftRow({ type: 'other' });
        other.flavours.find(f => f.dataset.flavour === 'IND').classList.add('active');
        other.rdwCb.checked = true;
        assert.equal(readRowDraft(other.r).flavour, 'IND');
        assert.equal(readRowDraft(other.r).rdw, true);
        const al = draftRow({ type: 'annual_leave', alSwapAsk: '1' });
        al.r.dataset.alSwap = 'yes';
        assert.equal(readRowDraft(al.r).swap, 'yes');
        assert.deepEqual(readRowDraft(draftRow({ existingId: 'ov1' }).r), { date: '2026-12-08', remove: true });
        assert.equal(readRowDraft(draftRow({ type: 'sick', existingId: 'ov1', prefilled: true }).r), null, 'an untouched prefill is not work');
    });

    test('a change goes back over an untouched prefill as a STAGED change, times and all', () => {
        const target = draftRow({ type: 'annual_leave', existingId: 'ov1', prefilled: true });
        assert.equal(applyRowDraft(target.r, { date: '2026-12-08', type: 'shift', start: '06:00', end: '14:00' }), true);
        assert.equal(target.r.dataset.type, 'shift');
        assert.equal(target.r.classList.contains('prefilled-existing'), false, 'it now counts as staged');
        assert.deepEqual([target.startEl.value, target.endEl.value], ['06:00', '14:00']);
        assert.deepEqual(target.pills.filter(p => p.classList.contains('active')).map(p => p.dataset.type), ['shift']);
        assert.equal(isStagedRow(target.r), true);
    });

    test('a removal goes back as a staged DELETE — and only while there is still a record to remove', () => {
        const target = draftRow({ type: 'sick', existingId: 'ov1', prefilled: true });
        assert.equal(applyRowDraft(target.r, { date: '2026-12-08', remove: true }), true);
        assert.equal(target.r.dataset.type, undefined);
        assert.equal(isStagedRow(target.r), true);
        const gone = draftRow();
        assert.equal(applyRowDraft(gone.r, { date: '2026-12-08', remove: true }), false);
        assert.equal(isStagedRow(gone.r), false);
    });

    test('a type the day no longer offers is refused, and the row is left EXACTLY as it was — no phantom edit', () => {
        const sunday = draftRow({ type: 'rdw', existingId: 'ov1', prefilled: true, disabled: ['annual_leave', 'sick', 'other', 'shift'] });
        assert.equal(applyRowDraft(sunday.r, { date: '2026-12-06', type: 'annual_leave' }), false);
        assert.equal(sunday.r.classList.contains('prefilled-existing'), true, 'a cleared prefill flag alone would stage the old value');
        assert.equal(sunday.r.dataset.type, 'rdw');
        assert.equal(applyRowDraft(draftRow().r, { date: '2026-12-08', type: 'not-a-type' }), false);
    });

    test('an Other day comes back with its flavour and tick; the tick a rest day locks stays locked', () => {
        const target = draftRow();
        applyRowDraft(target.r, { date: '2026-12-08', type: 'other', flavour: 'IND', rdw: true });
        assert.deepEqual(target.flavours.filter(f => f.classList.contains('active')).map(f => f.dataset.flavour), ['IND']);
        assert.equal(target.rdwCb.checked, true);
        const restDay = draftRow({ baseIsRd: '1' });
        restDay.rdwCb.disabled = true; restDay.rdwCb.checked = true;
        applyRowDraft(restDay.r, { date: '2026-12-08', type: 'other', flavour: 'TRG', rdw: false });
        assert.equal(restDay.rdwCb.checked, true, 'RDW is automatic on a rest day');
    });

    test('a record saved before the day refused its type can be REMOVED by selecting it again — and never picked afresh (owner, 20 Nov 2026)', () => {
        // A Spare on Boxing Day from before v26.38: restrictDayPills has the Other pill off.
        const boxing = draftRow({ date: '2026-12-26', existingId: 'ov1', disabled: ['other'] });
        const other = boxing.pills.find(p => p.dataset.type === 'other');
        prefillRow(boxing.r, { id: 'ov1', date: '2026-12-26', type: 'spare_shift', value: 'SPARE' });
        assert.equal(other.classList.contains('active'), true, 'premise: the saved Spare is drawn under Other');
        assert.equal(other.disabled, false, 'its pill is on, so a tap can take it away');
        _deactivateRow(boxing.r, null, boxing.pills, boxing.startEl, boxing.endEl);   // …the tap
        assert.equal(boxing.r.dataset.type, undefined);
        assert.equal(isStagedRow(boxing.r), true, 'a staged removal of the saved record');
        assert.equal(other.disabled, true, 'and the pill is off again — the day still takes no Other');
        prefillRow(boxing.r, { id: 'ov1', date: '2026-12-26', type: 'spare_shift', value: 'SPARE' });   // unticked: back to the record
        assert.equal(other.disabled, false);
        _activateRow(boxing.r, null, boxing.pills, boxing.startEl, boxing.endEl, 'correction');          // replaced by another type
        assert.equal(other.disabled, true, 'not the row\'s type any more, so off');
        // …and a kept draft cannot put a NEW choice back on that pill (review, 20 Nov 2026): once a reload
        // has drawn the record, the pill is on, and a Training or Spare draft read as available, then was
        // refused at Save. A removal still comes back.
        prefillRow(boxing.r, { id: 'ov1', date: '2026-12-26', type: 'spare_shift', value: 'SPARE' });
        for (const flavour of ['TRG', 'SPARE']) {
            assert.equal(applyRowDraft(boxing.r, { date: '2026-12-26', type: 'other', flavour }), false, flavour);
        }
        assert.equal(applyRowDraft(boxing.r, { date: '2026-12-26', remove: true }), true);
        // A pill the day takes is never touched by any of this.
        const open = draftRow({ date: '2026-12-08', existingId: 'ov2' });
        prefillRow(open.r, { id: 'ov2', date: '2026-12-08', type: 'annual_leave', value: 'AL' });
        _deactivateRow(open.r, null, open.pills, open.startEl, open.endEl);
        assert.equal(open.pills.some(p => p.disabled), false);
    });

    test('a Spare the row now turns off (Christmas Day) is refused, and the row is left as it was (review, 20 Nov 2026)', () => {
        const xmas = draftRow({ date: '2026-12-25', type: 'annual_leave', existingId: 'ov1', prefilled: true });
        xmas.flavours.find(f => f.dataset.flavour === 'SPARE').disabled = true;
        assert.equal(applyRowDraft(xmas.r, { date: '2026-12-25', type: 'other', flavour: 'SPARE' }), false,
            'put back pressed, it read as available and Save then refused it');
        assert.equal(xmas.r.classList.contains('prefilled-existing'), true, 'no phantom edit');
        assert.equal(xmas.r.dataset.type, 'annual_leave');
        assert.equal(xmas.flavours.some(f => f.classList.contains('active')), false);
        // …while a flavour still on that day comes back as before.
        assert.equal(applyRowDraft(xmas.r, { date: '2026-12-25', type: 'other', flavour: 'TRG' }), true);
    });

    test('the swapped-day answer comes back only where the day is asked about now', () => {
        const asked = draftRow({ alSwapAsk: '1' });
        applyRowDraft(asked.r, { date: '2026-12-08', type: 'annual_leave', swap: 'yes' });
        assert.equal(asked.swapBox.hidden, false);
        assert.equal(asked.r.dataset.alSwap, 'yes');
        const notAsked = draftRow({ alSwapAsk: '' });
        applyRowDraft(notAsked.r, { date: '2026-12-08', type: 'annual_leave', swap: 'yes' });
        assert.equal(notAsked.r.dataset.alSwap, undefined, 'a stale answer would charge a day nobody was asked about');
    });
});

describe('a week of staged rows, kept and put back', () => {
    // Records as the page holds them. A row's baseline is the record it was DRAWN from (prefillRow), kept
    // whole (keptRecord, override-compare.js), and compared on the way back by the rule a save uses.
    const recOf = (/** @type {string} */ date, /** @type {any} */ over = {}) => ({ id: `ov-${date}`, memberName: 'G. Miller', date,
        type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'G. Miller', createdAt: { toMillis: () => 1_000 }, ...over });
    /** A row drawn from `rec`, then edited as a tap would (`applyRowDraft`). @param {any} rec @param {any} edit */
    const editedOver = (rec, edit) => {
        const x = draftRow({ date: rec.date, existingId: rec.id });
        prefillRow(x.r, rec);
        applyRowDraft(x.r, { date: rec.date, ...edit });
        return x;
    };
    const throughStorage = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));

    test('read: only the staged rows, each carrying the whole record its row was DRAWN from', () => {
        const left = recOf('2026-12-09', { type: 'rdw', value: '09:00-17:00' });
        const shown = recOf('2026-12-10', { note: 'half term' });
        const untouched = draftRow({ date: '2026-12-07' });
        const overEmpty = draftRow({ date: '2026-12-08', type: 'sick' });
        const alone = draftRow({ date: '2026-12-09', existingId: left.id });
        prefillRow(alone.r, left);
        const removal = editedOver(shown, { remove: true });
        const kept = readWeekDraft(gridOf([untouched.r, overEmpty.r, alone.r, removal.r]));
        assert.deepEqual(kept.map(k => [k.date, k.type ?? 'remove']), [['2026-12-08', 'sick'], ['2026-12-10', 'remove']]);
        assert.equal(kept[0].was, null, 'a row drawn from nothing kept nothing');
        assert.deepEqual(kept[1].was, keptRecord(shown), 'the whole record, as a save compares it');
    });

    test('put back: a day whose saved record has changed since, in any field a save compares, is LEFT and named', () => {
        const same = recOf('2026-12-10'), moved = recOf('2026-12-11'), noted = recOf('2026-12-12'), resaved = recOf('2026-12-13');
        const nowOn = /** @type {Record<string, any>} */ ({
            '2026-12-09': recOf('2026-12-09', { type: 'sick', value: 'SICK' }),   // a colleague recorded an absence since
            '2026-12-10': same,
            '2026-12-11': { ...moved, leaveYear: 2027 },                         // the review's cases: a leave year moved,
            '2026-12-12': { ...noted, note: 'swap agreed' },                     // a note written,
            '2026-12-13': { ...resaved, createdAt: { toMillis: () => 2_000 } },  // the same value saved again
        });
        const dates = ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
        const fresh = dates.map(date => draftRow({ date }));
        const { put, left } = applyWeekDraft(gridOf(fresh.map(x => x.r)), throughStorage([
            { date: '2026-12-08', type: 'shift', start: '06:00', end: '14:00', was: null },
            { date: '2026-12-09', type: 'annual_leave', was: null },
            { date: '2026-12-10', type: 'sick', was: keptRecord(same) },
            { date: '2026-12-11', type: 'sick', was: keptRecord(moved) },
            { date: '2026-12-12', type: 'sick', was: keptRecord(noted) },
            { date: '2026-12-13', type: 'sick', was: keptRecord(resaved) },
            { date: '2026-12-14', type: 'rdw', was: null },   // not in this week any more
            null, { date: 42 },
        ]), d => nowOn[d] ?? null);
        assert.equal(put, 2);
        assert.deepEqual(left, ['2026-12-09', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
        assert.equal(fresh[0].r.dataset.type, 'shift');
        assert.equal(fresh[2].r.dataset.type, 'sick', 'an unchanged record takes its edit back');
        for (const i of [1, 3, 4, 5]) assert.equal(fresh[i].r.dataset.type, undefined, `${dates[i]}: put over a record nobody has looked at again`);
    });

    test('the baseline is what the row SHOWED: a newer record the cache took in since is not what the edit was made over', () => {
        // A load that lands while edits are staged leaves the rows alone (`_drawnFrom`), so by the time the page
        // is hidden the cache can hold a colleague's newer record for a day whose row still shows the old one.
        const shown = recOf('2026-12-10'), colleagues = recOf('2026-12-10', { note: 'moved to 2027', changedBy: 'S. Manager', createdAt: { toMillis: () => 9_000 } });
        const [k] = throughStorage(readWeekDraft(gridOf([editedOver(shown, { type: 'sick' }).r])));
        const fresh = draftRow({ date: shown.date, existingId: shown.id });
        prefillRow(fresh.r, colleagues);
        assert.deepEqual(applyWeekDraft(gridOf([fresh.r]), [k], () => colleagues), { put: 0, left: ['2026-12-10'] });
        assert.equal(isStagedRow(fresh.r), false, 'the colleague\'s record is left as it was drawn');
    });

    test('the round trip: what is read off one grid comes back identical on a freshly drawn one', () => {
        const rec = recOf('2026-12-10', { type: 'sick', value: 'SICK' });
        const before = [draftRow({ date: '2026-12-08', type: 'shift', start: '07:15', end: '15:15' }),
            draftRow({ date: '2026-12-09', type: 'annual_leave', alSwapAsk: '1' }), editedOver(rec, { remove: true })];
        before[1].r.dataset.alSwap = 'yes';   // the rest-day warning, accepted
        const kept = throughStorage(readWeekDraft(gridOf(before.map(x => x.r))));   // through storage
        const after = [draftRow({ date: '2026-12-08' }), draftRow({ date: '2026-12-09', alSwapAsk: '1' }),
            draftRow({ date: '2026-12-10', existingId: rec.id })];
        prefillRow(after[2].r, rec);
        const nowOn = /** @type {Record<string, any>} */ ({ '2026-12-10': rec });
        assert.deepEqual(applyWeekDraft(gridOf(after.map(x => x.r)), kept, d => nowOn[d] ?? null), { put: 3, left: [] });
        assert.deepEqual(throughStorage(readWeekDraft(gridOf(after.map(x => x.r)))), kept);
    });

    // THE WARNING HAS ONE ANSWER (owner, 30 Nov 2026): a draft kept while the old question stood may hold "no",
    // which has no button now. Put back, it would be an answer the save reads, so only an acceptance comes back.
    test('a draft holding the retired "no" answer comes back UNACCEPTED; an acceptance comes back accepted', () => {
        const one = (/** @type {string} */ swap) => {
            const fresh = draftRow({ date: '2026-12-09', alSwapAsk: '1' });
            const { put } = applyWeekDraft(gridOf([fresh.r]), [{ date: '2026-12-09', type: 'annual_leave', swap, was: '' }], () => null);
            assert.equal(put, 1, 'premise: the row is put back');
            assert.equal(fresh.swapBox.hidden, false, 'premise: the warning shows on it');
            return fresh;
        };
        const no = one('no');
        assert.equal(no.r.dataset.alSwap, undefined, 'the old "no" is not an answer any more');
        assert.notEqual(no.swapBtns[0].getAttribute('aria-pressed'), 'true', 'nor drawn as accepted');
        const yes = one('yes');
        assert.equal(yes.r.dataset.alSwap, 'yes');
        assert.equal(yes.swapBtns[0].getAttribute('aria-pressed'), 'true');
    });

    test('a row kept before v26.08, its `was` the old id|type|value, is compared as it was then, for its one day', () => {
        const nowOn = /** @type {Record<string, any>} */ ({ '2026-12-09': recOf('2026-12-09', { type: 'sick', value: 'SICK' }),
            '2026-12-10': recOf('2026-12-10', { note: 'not part of the old signature' }) });
        const fresh = ['2026-12-08', '2026-12-09', '2026-12-10'].map(date => draftRow({ date }));
        const { put, left } = applyWeekDraft(gridOf(fresh.map(x => x.r)), [
            { date: '2026-12-08', type: 'shift', start: '06:00', end: '14:00', was: '' },
            { date: '2026-12-09', type: 'annual_leave', was: '' },                          // booked since: changed
            { date: '2026-12-10', type: 'sick', was: 'ov-2026-12-10|annual_leave|AL' },     // id, type and value as kept
        ], d => nowOn[d] ?? null);
        assert.deepEqual({ put, left }, { put: 2, left: ['2026-12-09'] });
    });

    // RULE 6 (unsaved-draft.js, v25.97): a draft kept mid-save carries what that save was SENDING. Found
    // on the real SDK: the save landed, and the next load still asked "Restore your unsaved changes?"
    // about it — then named the day as changed since, about the member's own save.
    describe('what is still unsaved once the save that was in flight has had its outcome', () => {
        const sending = [
            { member: 'G. Miller', date: '2026-12-08', type: 'sick', value: 'SICK' },
            { member: 'G. Miller', date: '2026-12-09', type: 'annual_leave', value: 'AL' },
            { member: 'G. Miller', date: '2026-12-10', removeId: 'ov10' },
        ];
        const rows = [
            { date: '2026-12-08', type: 'sick', was: '' },
            { date: '2026-12-09', type: 'annual_leave', was: '' },
            { date: '2026-12-10', remove: true, was: 'ov10|shift|06:00-14:00' },
            { date: '2026-12-11', type: 'shift', start: '06:00', end: '14:00', was: '' },   // not part of that save
        ];
        const dates = (/** @type {any} */ d) => d?.rows.map((/** @type {any} */ r) => r.date) ?? null;

        test('a day that holds what the save sent, or whose deleted record is gone, has landed; the rest is still unsaved', () => {
            const onDay = { '2026-12-08': { type: 'sick', value: 'SICK' } };   // 12-09's save never landed
            const left = unsavedWeekDraft({ rows, sending }, (/** @type {string} */ d) => onDay[d], () => false);
            assert.deepEqual(dates(left), ['2026-12-09', '2026-12-11']);
        });

        test('all of it landed: nothing is left to ask about', () => {
            const onDay = { '2026-12-08': { type: 'sick', value: 'SICK' }, '2026-12-09': { type: 'annual_leave', value: 'AL' } };
            assert.equal(unsavedWeekDraft({ rows: rows.slice(0, 3), sending }, (/** @type {string} */ d) => onDay[d], () => false), null);
        });

        test('a day holding something ELSE now is still unsaved — Restore is what names a colleague\'s change', () => {
            const onDay = { '2026-12-08': { type: 'shift', value: '06:00-14:00' } };
            assert.deepEqual(dates(unsavedWeekDraft({ rows: rows.slice(0, 1), sending }, (/** @type {string} */ d) => onDay[d], () => false)), ['2026-12-08']);
            // …and so is the same KIND of day at other hours: a colleague's 07:00 shift is not this 06:00 one.
            const shiftSent = [{ member: 'G. Miller', date: '2026-12-11', type: 'shift', value: '06:00-14:00' }];
            assert.deepEqual(dates(unsavedWeekDraft({ rows: [rows[3]], sending: shiftSent }, () => ({ type: 'shift', value: '07:00-15:00' }), () => false)), ['2026-12-11']);
            assert.equal(unsavedWeekDraft({ rows: [rows[3]], sending: shiftSent }, () => ({ type: 'shift', value: '06:00-14:00' }), () => false), null);
        });

        test('a record the save was deleting that is still there was not deleted: still unsaved', () => {
            assert.deepEqual(dates(unsavedWeekDraft({ rows: [rows[2]], sending }, () => undefined, () => true)), ['2026-12-10']);
        });

        test('a draft kept with no save in flight is all still unsaved, exactly as it was', () => {
            const kept = { rows: rows.slice(0, 2) };
            assert.deepEqual(unsavedWeekDraft(kept, () => ({ type: 'sick', value: 'SICK' }), () => false), kept);
        });

        test('a row and a sent day that describe different changes are never matched', () => {
            // A removal is not answered by a write that landed on its day, nor a write by a deletion.
            const wrote = [{ member: 'G. Miller', date: '2026-12-10', type: 'sick', value: 'SICK' }];
            assert.deepEqual(dates(unsavedWeekDraft({ rows: [rows[2]], sending: wrote }, () => ({ type: 'sick', value: 'SICK' }), () => false)), ['2026-12-10']);
            const deleted = [{ member: 'G. Miller', date: '2026-12-08', removeId: 'ov8' }];
            assert.deepEqual(dates(unsavedWeekDraft({ rows: rows.slice(0, 1), sending: deleted }, () => undefined, () => false)), ['2026-12-08']);
        });

        test('what a save sends: each day it writes, and each record it deletes, by the day its row named', () => {
            const toSave = [{ memberName: 'G. Miller', date: '2026-12-08', type: 'sick', value: 'SICK' }];
            const removed = [{ memberName: 'G. Miller', date: '2026-12-10' }, null, { date: '2026-12-12' }];
            assert.deepEqual(sendingEntries(toSave, ['ov10', 'ovX', 'ov12'], removed, 'G. Miller'), [
                { member: 'G. Miller', date: '2026-12-08', type: 'sick', value: 'SICK' },
                { member: 'G. Miller', date: '2026-12-10', removeId: 'ov10' },
                // 'ovX' has no row to name its day, and rule 6 can only ask a day: it is left out.
                { member: 'G. Miller', date: '2026-12-12', removeId: 'ov12' },   // a row that did not say whose: the week's
            ]);
        });

        test('a kept week carries only the member on screen\'s part of the save, and no list when there is none', () => {
            const kept = rows.slice(0, 1);
            const theirs = { member: 'A. Colleague', date: '2026-12-08', type: 'annual_leave', value: 'AL' };
            assert.deepEqual(keptWeekDraft(kept, [...sending, theirs], 'G. Miller'), { rows: kept, sending });
            assert.deepEqual(keptWeekDraft(kept, null, 'G. Miller'), { rows: kept }, 'no save in flight');
            assert.deepEqual(keptWeekDraft(kept, [theirs], 'G. Miller'), { rows: kept }, 'only a colleague\'s: no `sending` at all');
        });

        test('read back from storage, nothing it cannot read counts as landed', () => {
            assert.deepEqual(dates(unsavedWeekDraft({ rows: rows.slice(0, 1), sending: 'nonsense' }, () => ({ type: 'sick', value: 'SICK' }), () => false)), ['2026-12-08']);
            assert.deepEqual(dates(unsavedWeekDraft({ rows: rows.slice(0, 1), sending: [null, { date: 7 }] }, () => ({ type: 'sick', value: 'SICK' }), () => false)), ['2026-12-08']);
            assert.equal(unsavedWeekDraft({ rows: 'nonsense' }, () => undefined, () => false), null);
        });
    });
});

// A ROW DRAWN FROM ITS SAVED RECORD (prefillRow)
// What a manager reads as "already recorded" on each day. Each kind of record is drawn differently:
// times split out of a shift, none for a fixed type, an Other day read through its grammar, and
// Spare shown under Other.
const pressed = (/** @type {any} */ x) => x.pills.filter((/** @type {any} */ p) => p.classList.contains('active')).map((/** @type {any} */ p) => p.dataset.type);
const chips   = (/** @type {any} */ x) => x.flavours.filter((/** @type {any} */ f) => f.classList.contains('active')).map((/** @type {any} */ f) => f.dataset.flavour);

describe('prefillRow draws a row as its saved record', () => {
    test('a shift: its type, its times, and marked as an untouched prefill', () => {
        const x = draftRow();
        prefillRow(x.r, { type: 'shift', value: '07:00-15:00' });
        assert.deepEqual(pressed(x), ['shift']);
        assert.deepEqual([x.startEl.value, x.endEl.value], ['07:00', '15:00']);
        assert.equal(x.r.classList.contains('prefilled-existing'), true);
        assert.equal(isStagedRow(x.r), false, 'a saved record is not staged work');
        assert.equal(x.r.querySelector('.day-cb').checked, false, 'nor a day ticked for Apply (owner, 10 Nov 2026)');
    });

    test('drawn again over an edit, a row is the saved record and nothing else', () => {
        const x = draftRow();
        prefillRow(x.r, { type: 'shift', value: '07:00-15:00' });
        applyRowDraft(x.r, { date: '2026-12-08', type: 'other', flavour: 'TRG', start: '09:00', end: '12:00' });
        prefillRow(x.r, { type: 'annual_leave', value: 'AL' });
        assert.deepEqual(pressed(x), ['annual_leave']);
        assert.deepEqual(chips(x), [], 'no flavour left over from the edit');
        assert.deepEqual([x.startEl.value, x.endEl.value], ['', ''], 'nor its times');
        assert.equal(isStagedRow(x.r), false);
    });

    test('an Other day is read through its grammar: flavour, RDW tick and times', () => {
        const x = draftRow();
        prefillRow(x.r, { type: 'other', value: 'IND RDW 08:00-16:00' });
        assert.deepEqual(pressed(x), ['other']);
        assert.deepEqual(chips(x), ['IND']);
        assert.equal(x.rdwCb.checked, true);
        assert.deepEqual([x.startEl.value, x.endEl.value], ['08:00', '16:00'], 'not shredded on its first hyphen');
        assert.equal(x.r.classList.contains('other-spare'), false, 'only the Spare chip hides the times and the RDW tick');
    });

    test('a Spare record shows under Other, with the Spare chip and no times', () => {
        const x = draftRow();
        prefillRow(x.r, { type: 'spare_shift', value: 'SPARE' });
        assert.deepEqual(pressed(x), ['other']);
        assert.deepEqual(chips(x), ['SPARE']);
        assert.equal(x.r.classList.contains('other-spare'), true);
        assert.deepEqual([x.startEl.value, x.endEl.value], ['', '']);
    });
});

// THE WEEK LABEL NAMES ITS YEAR (owner, 10 Dec 2026: "The year is missing from the admin date picker")
// From 29 Nov 2026 to 10 Dec 2026 a week in this year named none.
const { shortWeekLabel, updateWeekNavLabel } = await import('../admin-week-editor.js');
describe('the week navigator drawn for a date', () => {
    /** Draw it for `iso`; what the label shows, its accessible name, and whether each arrow is off. */
    const drawn = iso => {
        const label = put('weekNavLabel'), attrs = {};
        label.setAttribute = (k, v) => { attrs[k] = v; };
        const prev = put('prevWeekBtn'), next = put('nextWeekBtn');
        updateWeekNavLabel(iso);
        return { text: label.textContent, name: attrs['aria-label'], current: label.classList.contains('is-current-week'), off: [prev.disabled, next.disabled] };
    };

    test('its accessible name starts with the week it shows (WCAG 2.5.3), and says what pressing it does', () => {
        const { text, name } = drawn('2026-12-08');
        assert.equal(text, shortWeekLabel(new Date(2026, 11, 6), new Date(2026, 11, 12)));
        assert.equal(name, `${text} — pick a date to jump to the week it falls in`);
    });

    test('this week is marked from any of its days, and the weeks either side are not', () => {
        const now = new Date(), sun = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
        const day = n => { const d = new Date(sun); d.setDate(sun.getDate() + n); return formatISO(d); };
        assert.deepEqual([-1, 0, 6, 7].map(n => drawn(day(n)).current), [false, true, true, false]);
    });

    test('no arrow into a week outside the configured years; both live between', () => {
        assert.deepEqual(drawn(`${CONFIG.MIN_YEAR}-01-01`).off, [true, false]);
        assert.deepEqual(drawn('2026-12-31').off, [false, false], 'the week across a New Year inside the years');
        assert.deepEqual(drawn(`${CONFIG.MAX_YEAR}-12-31`).off, [false, true]);
    });
});

test('the week\'s own day markers are explained under it, and a week with none has no legend', () => {
    const build = iso => { put('fieldMember').value = 'G. Miller'; const c = makeEl(); buildWeekGridInto(c, iso); return c.innerHTML; };
    const icons = [...build('2026-12-25').matchAll(/class="wbl-icon" aria-hidden="true">([^<]*)<\/span>([^<]*)</g)].map(m => [m[1], m[2]]);
    assert.deepEqual(icons, [['⭐', 'Bank holiday'], ['🎄', 'Christmas Day']], 'Fri 25 December 2026 is both, and no other day of that week is anything');
    const plain = '2026-09-08';
    assert.ok([6, 7, 8, 9, 10, 11, 12].every(d => !getSpecialDayBadges(new Date(2026, 8, d)).length), 'premise: a week with no marker');
    assert.doesNotMatch(build(plain), /week-badge-legend/);
});

describe('the week label', () => {
    /** The label as read: no-break spaces and word joiners as plain text. @param {string} s */
    const read = s => s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '');
    const week = (/** @type {string} */ sun) => { const a = new Date(`${sun}T12:00:00`); const b = new Date(a); b.setDate(a.getDate() + 6); return [a, b]; };

    test('every week names its year, this year\'s too', () => {
        assert.equal(read(shortWeekLabel(...week('2026-12-06'))), '6–12 Dec 2026');
        assert.equal(read(shortWeekLabel(...week('2026-11-29'))), '29 Nov–5 Dec 2026');
        assert.equal(read(shortWeekLabel(...week('2027-01-03'))), '3–9 Jan 2027');
    });

    test('the week across New Year keeps the year it starts in', () => {
        assert.equal(read(shortWeekLabel(...week('2026-12-27'))), '27 Dec 2026–2 Jan');
    });
});

// THE REST-DAY SHIFT HINT FOLLOWS THE ROW ON EVERY PATH (owner, 16 Dec 2026), as the rest-day leave warning does.
// Set by the pill handler alone, it stayed on a row unticked or bulk-deselected to nothing, and never showed for
// Shift that arrived by bulk apply or a kept draft.
describe('the rest-day Shift hint follows the row, not the pill', () => {
    test('shown for Shift staged on a base rest day by _activateRow (the pill and bulk apply), gone on _deactivateRow', () => {
        const d = draftRow({ baseIsRd: '1' });
        _activateRow(d.r, d.checkbox, d.pills, d.startEl, d.endEl, 'shift');
        assert.equal(d.rdHint.hidden, false, 'Shift on a rest day: choose RDW if it was worked');
        _deactivateRow(d.r, d.checkbox, d.pills, d.startEl, d.endEl);
        assert.equal(d.rdHint.hidden, true, 'unticked or deselected to nothing: no hint left on an empty row');
    });

    test('never for another type, nor on a day the pattern works', () => {
        const rest = draftRow({ baseIsRd: '1' });
        _activateRow(rest.r, rest.checkbox, rest.pills, rest.startEl, rest.endEl, 'rdw');
        assert.equal(rest.rdHint.hidden, true, 'RDW is the answer the hint asks for');
        const work = draftRow({ baseIsRd: '' });
        _activateRow(work.r, work.checkbox, work.pills, work.startEl, work.endEl, 'shift');
        assert.equal(work.rdHint.hidden, true, 'a worked day: Shift is right');
    });

    test('a kept draft restoring Shift on a rest day shows it; a saved, untouched Shift there does not', () => {
        const d = draftRow({ baseIsRd: '1' });
        assert.equal(applyRowDraft(d.r, { date: '2026-12-08', type: 'shift', start: '09:00', end: '17:00' }), true);
        assert.equal(d.rdHint.hidden, false);
        const saved = draftRow({ baseIsRd: '1' });
        prefillRow(saved.r, { id: 'ov1', type: 'shift', value: '09:00-17:00' });
        assert.equal(saved.rdHint.hidden, true, 'not being changed: not hinted');
    });
});

// THE RDW TICK ON AN OTHER DAY (OTHER_DAYS.md decision 8). Found by the break-it report (25 Dec 2026): the hand-built row
// these cases once ran on had no tick box, so a fault here only ever THREW; on the editor's own markup nothing noticed.
describe('the RDW tick on an Other day follows the base roster', () => {
    const choose = (/** @type {ReturnType<typeof draftRow>} */ d, /** @type {string} */ type) => _activateRow(d.r, d.checkbox, d.pills, d.startEl, d.endEl, type);
    test('choosing Other pre-ticks it on a base rest day, and never on a day the pattern works', () => {
        const rest = draftRow({ baseIsRd: '1' }), work = draftRow({ baseIsRd: '' });
        assert.deepEqual([rest.rdwCb.checked, work.rdwCb.checked], [false, false], 'premise: neither starts ticked');
        choose(rest, 'other');
        choose(work, 'other');
        assert.equal(rest.rdwCb.checked, true, 'work on a rest day is RDW');
        assert.equal(work.rdwCb.checked, false, 'a rostered day was marked as overtime');
    });

    test('deselecting the row unticks it — except the tick a rest day locks', () => {
        const work = draftRow({ baseIsRd: '' });
        choose(work, 'other');
        work.rdwCb.checked = true;
        _deactivateRow(work.r, work.checkbox, work.pills, work.startEl, work.endEl);
        assert.equal(work.rdwCb.checked, false, 'a tick left behind would come back with the next Other');
        const rest = draftRow({ baseIsRd: '1' });
        choose(rest, 'other');
        rest.rdwCb.disabled = true;   // as the grid locks it on a rest day
        _deactivateRow(rest.r, rest.checkbox, rest.pills, rest.startEl, rest.endEl);
        assert.equal(rest.rdwCb.checked, true, 'RDW is automatic on a rest day: its tick stays');
    });
});

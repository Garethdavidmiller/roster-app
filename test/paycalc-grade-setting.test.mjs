// @lane unit
/**
 * paycalc-grade-setting.test.mjs — the grade setting LOADED and SAVED through its real entry points.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-grade-setting.test.mjs
 *
 * `loadGradeSetting` is where a device's saved grade meets the dated roster for the first time, and
 * it runs once: a wrong conversion is not re-asked, it is simply what every payslip is priced with
 * from then on. So it is driven here end to end — the real module, the real period table, the real
 * roster rows — against a stand-in page that records what was painted, by what a wrong answer
 * costs: a promoted member left on one grade for every payslip (the defect this release ends), or a
 * grade somebody chose by hand silently replaced by the roster's (the 10 Nov 2026 rule).
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { fakeSession, quietFirebase } from './lib/fake-session.mjs';

// The REAL ls.js over memory storage. `_fail`: keys whose read storage refuses (`lsGetChecked` answers `ok: false`,
// `lsGet` null). `_delRefuse`: keys whose removal storage refuses (`lsDelVerified` answers false and the key stays).
const { store: _ls, refuse: { read: _fail, write: _setNot, remove: _delRefuse } } = installMemoryStorage();

quietFirebase(mock);
const who = fakeSession(mock);
const _realRosterData = await import('../roster-data.js?real');
const { teamMembers } = await import('../roster-member-data.js');
// The rows these tests sign in as, chosen by shape (payroll-anonymity.test.mjs).
const { PROMOTED, STEADY_CES, STEADY_CEA, INTO_MANAGEMENT } = await import('./lib/roster-rows.mjs');
mock.module('../roster-data.js', {
    namedExports: {
        ..._realRosterData,   // the shipped module; only what is listed below is replaced
        teamMembers, APP_VERSION: '13.00',
        getBankHolidays: () => [],   // No bank holidays (paycalc-periods.js reads them here since bhsForYear moved there, Nov 2026).
        CONFIG: { ADMIN_NAMES: [], LINKS_DESIGNERS: [], MAX_YEAR: 2027, MIN_YEAR: 2025 },
    },
});
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getRosterSuggestion: async () => ({}), fetchOverridesForPeriod: async () => {} },
});

const { SK } = await import('../paycalc-migrations.js');
const P = await import('../paycalc-periods.js');
const G = await import('../paycalc-grade-setting.js');
const S = await import('../paycalc-settings.js');
const { taxYearForPeriod } = await import('../paycalc-calc.js');

// ── A stand-in page: just what the grade controls touch, recording what they paint ───────────────
const classes = () => {
    const s = new Set();
    return {
        add: (/** @type {string} */ x) => s.add(x), remove: (/** @type {string} */ x) => s.delete(x),
        contains: (/** @type {string} */ x) => s.has(x),
        toggle(/** @type {string} */ x, /** @type {boolean} [on] */ on) { (on === undefined ? !s.has(x) : on) ? s.add(x) : s.delete(x); return s.has(x); },
    };
};
/** @type {string|null} */ let focused = null;
const fakeEl = (/** @type {string} */ id) => {
    /** @type {any} */ const el = {
        id, hidden: false, dataset: {}, textContent: '', classList: classes(), style: {},
        /** @type {Record<string, Function[]>} */ listeners: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (this.listeners[t] ||= []).push(f); },
        click() { for (const f of this.listeners.click || []) f({ target: this }); },
        focus() { focused = this.id; },
        appendChild(/** @type {any} */ c) { this.textContent += c.textContent ?? c.data ?? ''; return c; },
    };
    el.ownerDocument = { createElement: () => ({ setAttribute() {}, textContent: '' }), createTextNode: (/** @type {string} */ d) => ({ data: d }) };
    return el;
};
const fakeOption = (/** @type {string} */ value = '', /** @type {string} */ text = '') => ({ tagName: 'OPTION', value, textContent: text });
const fakeOptgroup = () => ({ tagName: 'OPTGROUP', label: '', /** @type {any[]} */ children: [],
    appendChild(/** @type {any} */ c) { this.children.push(c); return c; } });
const fakeSelect = (/** @type {string} */ id) => {
    /** @type {any} */ const sel = {
        id, tagName: 'SELECT', /** @type {any[]} */ children: [], _chosen: /** @type {any} */ (null), _cleared: false,
        get options() { return this.children.flatMap((/** @type {any} */ c) => c.tagName === 'OPTGROUP' ? c.children : [c]); },
        get selectedIndex() {
            const opts = this.options;
            if (this._chosen && opts.includes(this._chosen)) return opts.indexOf(this._chosen);
            return this._cleared || !opts.length ? -1 : 0;
        },
        get value() { const i = this.selectedIndex; return i === -1 ? '' : this.options[i].value; },
        set value(v) { this._chosen = this.options.find((/** @type {any} */ o) => o.value === String(v)) ?? null; this._cleared = !this._chosen; },
        set innerHTML(_v) { this.children = []; this._chosen = null; this._cleared = false; },
        get innerHTML() { return ''; },
        appendChild(/** @type {any} */ c) { this.children.push(c); this._cleared = false; return c; },
        insertBefore(/** @type {any} */ c, /** @type {any} */ ref) {
            const nodes = c.nodeType === 11 ? c.children.splice(0) : [c];
            const i = ref ? this.children.indexOf(ref) : -1;
            if (i === -1) this.children.push(...nodes); else this.children.splice(i, 0, ...nodes);
            this._cleared = false;
            return c;
        },
        /** @type {Function[]} */ _onChange: [],
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { if (t === 'change') this._onChange.push(f); },
        dispatchEvent(/** @type {any} */ e) { if (e.type === 'change') for (const f of this._onChange) f(e); return true; },
        querySelector: (/** @type {string} */ q) => (q === 'optgroup' ? (sel.children.find((/** @type {any} */ c) => c.tagName === 'OPTGROUP') ?? null) : null),
    };
    return sel;
};
/** @type {Record<string, any>} */ let page = {};
/** A fresh page, as a reload gives: the Grade box with its three choices, everything else blank. */
function openPage() {
    page = {};
    focused = null;
    /** @type {any} */ (globalThis).document = {
        getElementById: (/** @type {string} */ id) => (page[id] ??= fakeEl(id)),
        createElement: (/** @type {string} */ tag) => (tag === 'optgroup' ? fakeOptgroup() : fakeOption()),
        createDocumentFragment: () => ({ nodeType: 11, /** @type {any[]} */ children: [],
            appendChild(/** @type {any} */ c) { this.children.push(c); return c; } }),
    };
    page.gradeSelect = fakeSelect('gradeSelect');
    for (const v of ['roster', 'cea', 'ces']) page.gradeSelect.appendChild(fakeOption(v, v));
    page.gradeFrom = fakeSelect('gradeFrom');
    page.periodSelect = { value: '' };              // the payslip selector is not built yet
    for (const id of ['gradePrompt', 'gradeNote']) page[id] = Object.assign(fakeEl(id), { hidden: true });
    for (const id of ['gradePromptDone', 'gradeNoteDone']) page[id] = Object.assign(fakeEl(id), { hidden: true });
}
/** Open the calculator as `name` on `today`, with `stored` already on this device. */
function load(/** @type {string} */ name, /** @type {Record<string, string>} */ stored, /** @type {any} */ t, /** @type {Date} */ today) {
    t.mock.timers.enable({ apis: ['Date'], now: today });
    _ls.clear();
    for (const [k, v] of Object.entries(stored)) _ls.set(/** @type {any} */ (SK)[k], v);
    who.signInAs(name);
    P.setEarliestVisiblePeriod(teamMembers.find(m => m.name === name));
    openPage();
    G.loadGradeSetting();
}
const NOV_13 = new Date(2026, 10, 13, 10);

afterEach(() => { P.setEarliestVisiblePeriod(null); who.signOut(); _fail.clear(); _setNot.clear(); _delRefuse.clear(); });

describe('a grade saved before grades had dates is converted once, on load', () => {
    test('the promoted row: a saved CEA is one the roster gives, so the roster takes over, dates and all', (t) => {
        load(PROMOTED, { grade: 'cea' }, t, NOV_13);
        assert.equal(_ls.get(SK.grade), 'roster');
        assert.equal(_ls.has(SK.gradeFrom), false);
        assert.deepEqual(G.getGradeSetting(), { grade: 'roster', from: 0 });
        assert.equal(page.gradeSelect.value, 'roster');
        assert.equal(page.gradeFromField.classList.contains('hidden'), true, 'the roster needs no "from which payslip?"');
        assert.equal(page.gradeRosterLine.textContent, 'The roster lists you as CEA until 21 November 2026, then CES from 22 November 2026.');
        assert.equal(page.gradeRosterLine.hidden, false);
        assert.equal(page.gradePrompt.hidden, true, 'with the roster deciding there is nothing to ask');
    });

    // COULD NOT READ IS NOT "NO DATE" (paycalc-unread.js): a refused read of the date took a grade the
    // member chose for one saved before grades had dates, and converted it — here, to the roster's.
    test('a date storage would not read: nothing is converted or painted, and the load says it did not read', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOV_13 });
        _ls.clear();
        _ls.set(SK.grade, 'cea'); _ls.set(SK.gradeFrom, '50');
        who.signInAs(PROMOTED);
        P.setEarliestVisiblePeriod(teamMembers.find(m => m.name === PROMOTED));
        openPage();
        _fail.add(SK.gradeFrom);
        assert.equal(G.loadGradeSetting(), false);
        assert.equal(_ls.get(SK.grade), 'cea', 'the chosen grade is not handed to the roster');
        assert.equal(_ls.get(SK.gradeFrom), '50');
        assert.deepEqual(G.getGradeSetting(), { grade: 'roster', from: 0 }, 'one ask, answered as the roster');
        _fail.clear();
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: 50 }, '…and never CACHED as the roster: the next ask reads');
        assert.equal(G.loadGradeSetting(), true, 'read, it loads as before');
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: 50 });
    });

    test('a grade the member KEPT over the roster\'s stays theirs, from the first payslip they can see', (t) => {
        load(PROMOTED, { grade: 'cea', gradeKept: 'ces' }, t, NOV_13);
        const first = String(P.visiblePeriods()[0].num);
        assert.equal(_ls.get(SK.grade), 'cea');
        assert.equal(_ls.get(SK.gradeFrom), first);
        assert.equal(page.gradeSelect.value, 'cea');
        assert.equal(page.gradeFromField.classList.contains('hidden'), false);
        assert.equal(page.gradeFrom.value, first, 'the payslip on record, shown');
    });

    test('a grade the roster never gives the member stays, and is asked about as it always was', (t) => {
        load(STEADY_CES, { grade: 'cea' }, t, NOV_13);
        assert.equal(_ls.get(SK.grade), 'cea');
        assert.equal(_ls.get(SK.gradeFrom), String(P.visiblePeriods()[0].num));
        assert.equal(page.gradeRosterLine.textContent, 'The roster lists you as CES.');
        assert.equal(page.gradePrompt.hidden, false);
        assert.equal(page.gradePromptText.textContent,
            'The roster lists you as CES (Customer Experience Supervisor), but this calculator is using CEA rates.');
    });

    // …and is NOT written down (whole-app review, 24 Nov 2026): a first visit that stored "roster" left the device
    // holding "Your settings", so a backup restored onto a new phone warned it would replace them.
    test('nothing saved is the roster\'s, and opening the page writes nothing', (t) => {
        load(STEADY_CES, {}, t, NOV_13);
        assert.equal(_ls.get(SK.grade), undefined, 'a first visit stored a grade nobody chose');
        assert.equal(_ls.get(SK.gradeFrom), undefined);
        assert.deepEqual(G.getGradeSetting(), { grade: 'roster', from: 0 });
        assert.equal(page.gradeSelect.value, 'roster');
        assert.equal(page.gradePrompt.hidden, true);
    });

    test('a setting already in the new shape is never converted again', (t) => {
        load(PROMOTED, { grade: 'ces', gradeFrom: '60' }, t, NOV_13);
        assert.equal(_ls.get(SK.grade), 'ces');
        assert.equal(_ls.get(SK.gradeFrom), '60');
        assert.deepEqual(G.getGradeSetting(), { grade: 'ces', from: 60 });
        assert.equal(page.gradeFrom.value, '60');
    });
});

describe('the one-time note: a change of grade on the roster needs nothing doing', () => {
    test('it is said once, with the day, and OK remembers it on this device', (t) => {
        load(PROMOTED, { grade: 'roster' }, t, NOV_13);
        assert.equal(page.gradeNote.hidden, false);
        assert.equal(page.gradeNoteText.textContent,
            'Your grade on the roster changes from CEA to CES on Sun 22 November 2026. Each payslip is priced at the '
            + 'grade you held while you worked it, so there is nothing for you to change.');
        page.gradeNoteOk.click();
        assert.equal(_ls.get(SK.gradeNote), '2026-11-22');
        assert.equal(page.gradeNoteDone.hidden, false);
        assert.equal(page.gradeNoteDone.textContent, "✓ Your grade’s dates are in Your Settings, under Grade.");
        assert.equal(focused, 'gradeNoteDone', 'the button pressed is gone, so focus goes to what happened');
        assert.equal(page.gradeNoteText.hidden, true);

        openPage();
        G.loadGradeSetting();
        assert.equal(page.gradeNote.hidden, true, 'said once: a reload does not say it again');
    });

    test('after the day it says the grade changed', (t) => {
        load(PROMOTED, { grade: 'roster' }, t, new Date(2026, 11, 20, 10));
        assert.match(page.gradeNoteText.textContent, /^Your grade on the roster changed from CEA to CES on Sun 22 November 2026\./);
    });

    test('a grade chosen by hand is the grade prompt\'s business, not the note\'s', (t) => {
        load(PROMOTED, { grade: 'cea', gradeFrom: '50' }, t, NOV_13);
        assert.equal(page.gradeNote.hidden, true);
    });

    test('nothing is said to a member whose grade never changed', (t) => {
        load(STEADY_CES, { grade: 'roster' }, t, NOV_13);
        assert.equal(page.gradeNote.hidden, true);
    });

    test('nothing is said to a member the page does not price — the manager row, refused before anything', (t) => {
        load(INTO_MANAGEMENT, { grade: 'roster' }, t, NOV_13);
        assert.equal(page.gradeNote.hidden, true);
    });
});

describe('saving the setting from the Grade box', () => {
    beforeEach(() => { who.signInAs(STEADY_CES); });

    test('a grade chosen by hand is stored with the payslip it starts from', (t) => {
        load(STEADY_CES, { grade: 'roster' }, t, NOV_13);
        page.gradeSelect.value = 'cea';
        page.gradeFrom.value = '58';
        G.saveGradeSetting(58);
        assert.equal(_ls.get(SK.grade), 'cea');
        assert.equal(_ls.get(SK.gradeFrom), '58');
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: 58 }, 'the cache follows the save');
        assert.equal(page.gradeFromField.classList.contains('hidden'), false);
    });

    test('From the roster forgets the payslip a chosen grade started from', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '58' }, t, NOV_13);
        page.gradeSelect.value = 'roster';
        G.saveGradeSetting(58);
        assert.equal(_ls.get(SK.grade), 'roster');
        assert.equal(_ls.has(SK.gradeFrom), false);
        assert.equal(page.gradeFromField.classList.contains('hidden'), true);
    });

    test('a "from which payslip?" with nothing chosen never overwrites the record (paycalc-3-8)', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '55' }, t, NOV_13);
        page.gradeFrom.value = '999';              // no option carries it: the select shows nothing
        assert.equal(page.gradeFrom.selectedIndex, -1, 'premise: nothing chosen');
        G.saveGradeSetting(58);
        assert.equal(_ls.get(SK.gradeFrom), '55');
    });

    test('a date storage would not read is not "no date": today\'s payslip is never written over the member\'s', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '55' }, t, NOV_13);
        page.gradeFrom.value = '999';              // nothing chosen, so the save asks storage for the date
        _fail.add(SK.gradeFrom);
        assert.equal(G.saveGradeSetting(58), false, 'the Settings card says it was not saved');
        _fail.clear();
        assert.equal(_ls.get(SK.gradeFrom), '55');
    });

    test('a grade chosen while the payslip box holds nothing starts at the payslip on screen, never the first', (t) => {
        // The box is built with the payslip on screen chosen, so this is the fallback for one that
        // holds nothing. Stored with no payslip at all, the grade would read as chosen from the very
        // first one — and re-price every payslip the member has had, which is what dated grades stop.
        load(STEADY_CES, { grade: 'roster' }, t, NOV_13);
        page.gradeSelect.value = 'cea';
        page.gradeFrom.value = '999';              // no option carries it: the select shows nothing
        assert.equal(page.gradeFrom.selectedIndex, -1, 'premise: nothing chosen');
        G.saveGradeSetting(58);
        assert.equal(_ls.get(SK.gradeFrom), '58');
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: 58 });
    });

    // THE FALLBACK ITSELF. The test above never reaches it: a first choice REBUILDS the box with a payslip
    // chosen, so its "nothing chosen" is gone before the save reads it — and its payslip on screen, 58, is
    // also the one being earned on 13 November, so "the payslip on screen" and "today's" could not be told
    // apart. Here the page has no such box at all (markup cached from before it existed) and an older
    // payslip is on screen.
    test('a page with no "from which payslip?" box dates a first choice from the payslip on screen — never today\'s', (t) => {
        load(STEADY_CES, { grade: 'roster' }, t, NOV_13);
        assert.notEqual(P.todaysPeriodNum(), 56, 'premise: the payslip on screen is not the one being earned today');
        const byId = /** @type {any} */ (globalThis).document.getElementById;
        /** @type {any} */ (globalThis).document.getElementById = (/** @type {string} */ id) => (id === 'gradeFrom' ? null : byId(id));
        page.periodSelect = { value: '56' };
        page.gradeSelect.value = 'cea';
        assert.equal(G.saveGradeSetting(56), true);
        assert.equal(_ls.get(SK.gradeFrom), '56', 'the grade was dated from today\'s payslip, leaving the one on screen at the old rate');
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: 56 });
    });

    // THE PAYSLIP ON SCREEN, NOT TODAY'S (17 Nov 2026). Settings load before the payslip selector
    // exists, so the hidden "from which payslip?" is built with the payslip being earned today. A
    // member viewing an older payslip who then chose CES had it dated from today's: the payslip in front
    // of them stayed at CEA rates, under a date naming another. Reproduced in a browser with its clock set to
    // 20 Dec 2026 and the 23 Oct payslip on screen: the box named 15 Jan 2027. The row is picked by SHAPE.
    test('a grade chosen for the first time starts at the payslip ON SCREEN — never today\'s', (t) => {
        const DEC_20 = new Date(2026, 11, 20, 10);
        load(STEADY_CEA, { grade: 'roster' }, t, DEC_20);
        who.signInAs(STEADY_CEA);
        const today = String(P.todaysPeriodNum());
        assert.equal(page.gradeFrom.value, today, 'premise: built before the selector existed, with today’s payslip');
        page.periodSelect = { value: '57' };       // the selector is built, and the 23 Oct payslip is on screen
        assert.notEqual(today, '57', 'premise: today’s payslip is another one');
        page.gradeSelect.value = 'ces';
        G.saveGradeSetting(57);
        assert.equal(_ls.get(SK.gradeFrom), '57', 'dated from today’s payslip, not the one on screen');
        assert.equal(page.gradeFrom.value, '57', 'and the box beneath the grade says so');
        assert.deepEqual(G.getGradeSetting(), { grade: 'ces', from: 57 });
    });

    test('…but once a grade is chosen, the payslip the member picks is the one kept', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '55' }, t, NOV_13);
        page.periodSelect = { value: '58' };
        page.gradeFrom.value = '57';               // the member picks another payslip in the box
        G.saveGradeSetting(58);
        assert.equal(_ls.get(SK.gradeFrom), '57', 'the pick was replaced by a default');
    });

    // A SECOND CHOICE HAS A START OF ITS OWN (owner, 27 Dec 2026). It took the first's, so a member back to CEA after acting
    // up as a CES had the payslips in between re-priced as a CEA too.
    const gradeOf = (/** @type {number} */ n) => G.gradeDaysFor(P.periodByNum(n))[0].grade;
    test('a second grade starts from the payslip on screen, and the first keeps the payslips before it', (t) => {
        load(STEADY_CEA, { grade: 'ces', gradeFrom: '55' }, t, NOV_13);
        page.periodSelect = { value: '58' };
        page.gradeSelect.value = 'cea';
        assert.equal(G.saveGradeSetting(58), true);
        assert.deepEqual([54, 55, 57, 58, 59].map(gradeOf), ['cea', 'ces', 'ces', 'cea', 'cea'], '54 is the roster’s; the CES payslips keep their rate');
        assert.equal(page.gradeFrom.value, '58', 'the box beneath the grade names the new start');
        assert.match(page.gradeFromEarlier.textContent, /^Earlier payslips keep the grade you chose for them: CES from the \d+ \w+ \d{4} payslip\. Before that, they follow the roster\.$/);
        // The reload reads it back, and moving the new start on gives the first its payslips again.
        openPage(); G.loadGradeSetting();
        assert.deepEqual([54, 57, 58].map(gradeOf), ['cea', 'ces', 'cea']);
        page.gradeFrom.value = '59';
        G.saveGradeSetting(59);
        assert.deepEqual([58, 59].map(gradeOf), ['ces', 'cea']);
        // A slip put right: the first grade again, and it carries on as if the second had not been picked.
        page.gradeSelect.value = 'ces';
        G.saveGradeSetting(59);
        assert.deepEqual(G.getGradeSetting(), { grade: 'ces', from: 55 });
        assert.equal(page.gradeFromEarlier.textContent, 'Earlier payslips follow the roster.');
    });

    // THE GUIDE'S OWN ORDER, on the acting-up payslips (review, 27 Dec 2026): pick the usual grade, then the payslip it starts from.
    test('picked with the first acting-up payslip on screen, then its payslip chosen: the ones between keep CES', (t) => {
        load(STEADY_CEA, { grade: 'ces', gradeFrom: '55' }, t, NOV_13);
        page.periodSelect = { value: '55' };
        page.gradeSelect.value = 'cea';
        G.saveGradeSetting(55);
        page.gradeFrom.value = '58';
        G.saveGradeSetting(55);
        assert.deepEqual([54, 55, 57, 58].map(gradeOf), ['cea', 'ces', 'ces', 'cea']);
    });
    test('a grade the device refused starts from the payslip it was picked on, whichever is on screen when it is kept', (t) => {
        for (const [who, stored, picked] of /** @type {const} */ ([[STEADY_CEA, { grade: 'ces', gradeFrom: '55' }, 'cea'], [STEADY_CEA, {}, 'ces']])) {
            load(who, stored, t, NOV_13);
            page.periodSelect = { value: '58' };
            page.gradeSelect.value = picked;
            _setNot.add(SK.grade); _setNot.add(SK.gradeFrom);
            assert.equal(G.saveGradeSetting(58), false);
            _setNot.clear();
            page.periodSelect = { value: '50' };      // an older payslip, and any edit in Settings
            assert.equal(G.saveGradeSetting(50), true);
            assert.deepEqual([G.getGradeSetting().grade, G.getGradeSetting().from], [picked, 58]);
            t.mock.timers.reset();
        }
    });

    test('a second grade not kept leaves the first exactly as it was', (t) => {
        load(STEADY_CEA, { grade: 'ces', gradeFrom: '55' }, t, NOV_13);
        page.periodSelect = { value: '58' };
        page.gradeSelect.value = 'cea';
        _setNot.add(SK.grade);                  // its date lands, the grade does not
        assert.equal(G.saveGradeSetting(58), false, 'the Settings card says it was not saved');
        _setNot.clear();
        assert.deepEqual([_ls.get(SK.grade), _ls.get(SK.gradeFrom)], ['ces', '55']);
        assert.deepEqual([55, 57, 58].map(gradeOf), ['ces', 'ces', 'ces']);
    });

    // THE STORED GRADE, READ, DECIDES WHETHER A CHOICE IS THE FIRST (review of v27.75). Storage refusing it
    // answered "the roster", so a grade the member had chosen and dated was taken for a first choice: the
    // "from which payslip?" was rebuilt from the payslip on screen and stored over theirs, re-pricing every
    // payslip between the two at the wrong grade (paycalc.md invariant 17). Storage refuses while the save
    // asks, then works; the cache is empty, as after any earlier save.
    test('a grade picked while the stored one cannot be read is not saved, and never re-dates the record', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '50' }, t, NOV_13);
        page.gradePrompt.dataset.answered = '1';  // the question is answered, so nothing re-reads between saves
        page.periodSelect = { value: '58' };       // another payslip on screen
        G.saveGradeSetting(58);                    // an earlier save (every Settings edit saves the grade): nothing cached
        assert.equal(_ls.get(SK.gradeFrom), '50', 'premise: the record');
        _fail.add(SK.grade);                       // storage refuses the stored grade's read ...
        page.gradeSelect.value = 'ces';            // ... as the member picks another grade
        assert.equal(G.saveGradeSetting(58), false, 'the Settings card says it was not saved');
        _fail.clear();                             // ... then works
        assert.equal(_ls.get(SK.gradeFrom), '50', 're-dated from the payslip on screen');
        assert.equal(_ls.get(SK.grade), 'cea', 'a grade written while the stored one was unread');
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: 50 });
    });

    // ...AND A PAYSLIP PRICED ON THAT UNREAD ASK IS NEVER PRICED (paycalc.md invariant 1). The same refusal
    // answered every pricing ask with the roster's grade: a hand-chosen CEA payslip priced at CES with nothing
    // on the page to say so. The settings now read as unread - `settingsRead()`, which the coordinator turns
    // into its "couldn't load your settings" state, as at a load - until a load reads the setting again.
    test('a payslip priced while the grade could not be read leaves the settings unread until a load reads it', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '50' }, t, NOV_13);
        page.gradePrompt.dataset.answered = '1';
        G.saveGradeSetting(58);                    // nothing cached
        const p = P.periodByNum(58);
        _fail.add(SK.grade);
        S.periodRate(taxYearForPeriod(p), p);      // what calculate() asks first
        _fail.clear();
        assert.equal(S.settingsRead(), false, 'a payslip was priced at the roster’s grade as though it were the member’s');
        S.periodRate(taxYearForPeriod(p), p);      // a later ask reads ...
        assert.equal(S.settingsRead(), false, '... but what was priced in between is still not the member’s');
        assert.equal(G.loadGradeSetting(), true);  // Try again: a load
        assert.equal(S.settingsRead(), true);
        assert.equal(G.gradeSettingRead(), true);
    });

    // paycalc-3 suspicion, confirmed: `saveSettings` asked only whether the settings' OWN reads worked, so in the
    // gap before calculate() locks the page, a Settings edit reached the writes with the grade unread.
    test('…and a Settings save in that gap writes nothing, as after any settings read that failed', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '50', code: '1257L' }, t, NOV_13);
        page.gradePrompt.dataset.answered = '1';
        G.saveGradeSetting(58);
        const p = P.periodByNum(58);
        _fail.add(SK.grade);
        S.periodRate(taxYearForPeriod(p), p);
        _fail.clear();
        assert.equal(S.settingsRead(), false, 'premise: the grade was not read');
        page.periodSelect.value = '58';
        page.taxCode = Object.assign(fakeEl('taxCode'), { value: '0T' });
        assert.equal(S.saveSettings(), false, 'the save reported nothing held');
        assert.equal(_ls.get(SK.code), '1257L', 'a setting was written while the grade was unread');
    });

    test('a save may hide the grade prompt, never raise it', (t) => {
        load(STEADY_CES, { grade: 'roster' }, t, NOV_13);
        assert.equal(page.gradePrompt.hidden, true);
        page.gradeSelect.value = 'cea';           // disagrees with the roster's CES …
        G.saveGradeSetting(58);
        assert.equal(page.gradePrompt.hidden, true, '… but the member has just answered the question themselves');
    });
});

// ── "USE" HALF KEPT PUTS BACK THE WHOLE SETTING (answerGradePrompt) ─────────────────────────────────
// "Use" stored "roster" but the date's delete did not verify, so the Grade box is put back. The put-back's
// save found the roster in storage, took the grade for one chosen for the first time, and dated it from the
// payslip on screen — replacing the member's own start, so earlier payslips were priced at the chosen grade
// from the wrong payslip (paycalc.md invariant 17). Driven through the real button, with the page's change
// handler standing in as saveSettings → saveGradeSetting.
describe('the grade prompt\'s "Use", not kept', () => {
    test('puts back the grade AND the payslip it started from — never the payslip on screen', (t) => {
        load(PROMOTED, { grade: 'cea', gradeFrom: '50' }, t, new Date(2026, 11, 20, 10));   // the roster has its date, so "Use" is the roster
        assert.equal(page.gradePrompt.hidden, false, 'premise: the question is asked');
        page.periodSelect = { value: '58' };       // another payslip on screen
        page.gradeSelect.addEventListener('change', () => G.saveGradeSetting(58));
        _delRefuse.add(SK.gradeFrom);              // "roster" is stored, the date's delete does not verify
        page.gradePromptUse.click();
        assert.equal(page.gradeSelect.value, 'cea', 'the Grade box is put back');
        assert.equal(_ls.get(SK.grade), 'cea');
        assert.equal(_ls.get(SK.gradeFrom), '50', 're-dated from the payslip on screen');
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: 50 });
        assert.equal(page.gradeFrom.value, '50', 'and the box beneath the grade says so');
        assert.match(page.gradePromptDone.textContent, /^⚠ Not saved/);
    });
});

// ── "USE", BACK FROM ACTING UP ──────────────────────────────────────────────────────────────────────────────
// It handed EVERY payslip to the roster, which knows nothing of the acting up, so those payslips lost their grade
// from the most prominent button on the page (review, 27 Dec 2026).
describe('the grade prompt\'s "Use", over payslips priced by hand', () => {
    const press = (/** @type {string} */ name, /** @type {Record<string, string>} */ stored, /** @type {any} */ t, /** @type {Date} */ today = new Date(2026, 11, 20, 10)) => {
        load(name, stored, t, today);
        assert.equal(page.gradePrompt.hidden, false, 'premise: the question is asked');
        const asked = P.todaysPeriodNum();
        page.gradeSelect.addEventListener('change', () => G.saveGradeSetting(asked));
        page.gradePromptUse.click();
        return asked;
    };
    test('starts from the payslip asked about, and says the ones before keep theirs', (t) => {
        const asked = press(STEADY_CEA, { grade: 'ces', gradeFrom: '55' }, t);
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: asked, before: [{ grade: 'ces', from: 55 }] });
        assert.equal(page.gradeSelect.value, 'cea');
        assert.match(page.gradePromptDone.textContent, /^✓ Now using CEA rates, from the \d+ \w+ \d{4} payslip\. The ones before it keep the grade you chose: if that was wrong too, choose “From the roster” in Your Settings\.$/);
    });
    for (const [why, name, stored] of /** @type {const} */ ([
        ['a choice that covers every payslip they can see', STEADY_CEA, { grade: 'ces', gradeFrom: '0' }],
        ['a change the roster has its own date for', PROMOTED, { grade: 'cea', gradeFrom: '55' }],
    ])) test(`CONTROL: ${why} goes back to the roster whole`, (t) => {
        press(name, stored, t);
        assert.deepEqual(G.getGradeSetting(), { grade: 'roster', from: 0 });
        assert.match(page.gradePromptDone.textContent, /^✓ Now using CE[AS] rates\.$/);
    });
    test('…from the first payslip on the list too, as a grade saved before grades had dates is', (t) => {
        load(STEADY_CEA, {}, t, new Date(2026, 11, 20, 10));
        const first = P.visiblePeriods()[0].num;
        t.mock.timers.reset();
        press(STEADY_CEA, { grade: 'ces', gradeFrom: String(first) }, t);
        assert.deepEqual(G.getGradeSetting(), { grade: 'roster', from: 0 });
    });
    test('an older payslip turned to before the answer does not become its start', (t) => {
        load(STEADY_CEA, { grade: 'ces', gradeFrom: '55' }, t, new Date(2026, 11, 20, 10));
        const asked = P.todaysPeriodNum();
        page.periodSelect = { value: '56' };
        page.gradeSelect.addEventListener('change', () => G.saveGradeSetting(56));
        page.gradePromptUse.click();
        assert.equal(G.getGradeSetting().from, asked);
    });
    test('CONTROL: asked on the very payslip it starts from, nothing before it is at stake', (t) => {
        const today = new Date(2026, 11, 20, 10);
        load(STEADY_CEA, {}, t, today);
        const n = P.todaysPeriodNum();
        t.mock.timers.reset();
        press(STEADY_CEA, { grade: 'ces', gradeFrom: String(n) }, t, today);
        assert.deepEqual(G.getGradeSetting(), { grade: 'roster', from: 0 });
    });
    test('not kept, the whole setting is put back', (t) => {
        load(STEADY_CEA, { grade: 'ces', gradeFrom: '55' }, t, new Date(2026, 11, 20, 10));
        page.gradeSelect.addEventListener('change', () => G.saveGradeSetting(P.todaysPeriodNum()));
        _setNot.add(SK.gradeFrom);                 // the grade lands, its date does not
        page.gradePromptUse.click();
        assert.deepEqual([_ls.get(SK.grade), _ls.get(SK.gradeFrom)], ['ces', '55']);
        assert.match(page.gradePromptDone.textContent, /^⚠ Not saved/);
    });
});

// ── A CHOSEN GRADE'S DATE BEFORE THE LIST STARTS IS KEPT (owner's call O3 on the shell audit, 16 Dec 2026) ────
// The pension opt-out start and the loan stop each keep a payslip the list no longer offers (offerRecordedPayslip,
// paycalc-3-8). The grade's date was CLAMPED to the first payslip on the list instead — and the next settings save
// stored that clamp, re-dating the member's choice. One rule now for every dated setting. A start date added after
// the choice was made is the real way a list comes to start later (the new-starter clamp).
describe('a chosen grade dated before the payslip list starts', () => {
    const SHORTER_LIST = { startDate: new Date(2026, 5, 15) };   // the list starts at that year's first payslip
    test('is shown as it is on record, and the next save keeps it', (t) => {
        load(STEADY_CES, {}, t, NOV_13);
        P.setEarliestVisiblePeriod(SHORTER_LIST);
        const RECORDED = P.visiblePeriods()[0].num - 3;
        _ls.set(SK.grade, 'cea'); _ls.set(SK.gradeFrom, String(RECORDED));
        openPage();
        G.loadGradeSetting();
        assert.equal(page.gradeFrom.value, String(RECORDED), 'the box named the first payslip on the list, not the one on record');
        page.periodSelect = { value: '58' };
        G.saveGradeSetting(58);                    // any settings save writes the grade with its date
        assert.equal(_ls.get(SK.gradeFrom), String(RECORDED), 'the save re-dated the member\'s grade to the first payslip on the list');
        assert.deepEqual(G.getGradeSetting(), { grade: 'cea', from: RECORDED });
    });
    test('CONTROL: a date on the list is shown as it is', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '55' }, t, NOV_13);
        assert.equal(page.gradeFrom.value, '55');
    });
});

// ── THE QUESTION IS ABOUT THE PAYSLIP ON SCREEN, FROM THE PAYSLIP THE CHOSEN GRADE STARTS (shell audit test gap) ──
// A grade chosen from a later payslip does not price the one on screen — the roster does — so there is nothing to
// ask about it. Without the date test the page asked "switch to CES?" over a payslip already priced as CES.
describe('the grade prompt asks only where the chosen grade prices the payslip', () => {
    test('a chosen grade that starts after the payslip on screen is not asked about', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '60' }, t, NOV_13);
        assert.ok(P.todaysPeriodNum() < 60, 'premise: today\'s payslip is before the chosen grade starts');
        assert.equal(page.gradePrompt.hidden, true, 'asked about a payslip the roster prices');
    });
    test('CONTROL: from the payslip on screen, it is asked', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '50' }, t, NOV_13);
        assert.ok(P.todaysPeriodNum() >= 50, 'premise');
        assert.equal(page.gradePrompt.hidden, false);
    });
    test('a question already asked is answered as asked, whichever payslip is on screen by then', (t) => {
        // The promoted row with CEA chosen by hand, asked on 20 Dec; then payslip 58, all CEA on the roster, is turned to.
        const turnToEarlier = () => {
            assert.equal(page.gradePrompt.hidden, false, 'premise: the question is asked');
            page.periodSelect = { value: '58' };
            page.gradeSelect.addEventListener('change', () => G.saveGradeSetting(58));
        };
        load(PROMOTED, { grade: 'cea', gradeFrom: '50' }, t, new Date(2026, 11, 20, 10));
        turnToEarlier();
        G.saveGradeSetting(58);                    // any Settings save there
        assert.equal(page.gradePrompt.hidden, false, 'a save on another payslip took the unanswered question down');
        page.gradePromptKeep.click();
        assert.equal(_ls.get(SK.gradeKept), 'ces', '"Keep" did nothing');
        assert.match(page.gradePromptDone.textContent, /^✓ Keeping CEA rates/);
        _ls.delete(SK.gradeKept); openPage(); G.loadGradeSetting();   // a reload, the question open again
        turnToEarlier();
        page.gradePromptUse.click();
        assert.equal(_ls.get(SK.grade), 'roster', '"Use" did nothing');
        assert.match(page.gradePromptDone.textContent, /^✓ Now using CES rates/);
    });
});

// ── A RE-READ PART-WAY THROUGH A VISIT RAISES NOTHING (shell audit, technical debt) ──────────────────────────
// Another tab changing a setting re-reads the settings here (paycalc-payslip-saving.js's storage listener → loadSettings's
// `again`), which ran this load as a first look: the grade question, or the one-time note, came up mid-visit
// under the member's finger. `mayAsk: false` may take either down, never put it up.
describe('loadGradeSetting with mayAsk: false', () => {
    test('raises neither the grade question nor the note', (t) => {
        load(STEADY_CES, { grade: 'roster' }, t, NOV_13);
        assert.equal(page.gradePrompt.hidden, true, 'premise: nothing asked');
        _ls.set(SK.grade, 'cea'); _ls.set(SK.gradeFrom, '50');   // another tab chooses CEA
        G.loadGradeSetting({ mayAsk: false });
        assert.equal(page.gradePrompt.hidden, true, 'the question came up mid-visit');
        G.loadGradeSetting();
        assert.equal(page.gradePrompt.hidden, false, 'CONTROL: a first look asks');
    });
    test('…and the note', (t) => {
        load(PROMOTED, { grade: 'cea', gradeFrom: '50' }, t, NOV_13);
        assert.equal(page.gradeNote.hidden, true, 'premise: a chosen grade gets no note');
        _ls.set(SK.grade, 'roster'); _ls.delete(SK.gradeFrom);                           // another tab hands back to the roster
        G.loadGradeSetting({ mayAsk: false });
        assert.equal(page.gradeNote.hidden, true, 'the note came up mid-visit');
        G.loadGradeSetting();
        assert.equal(page.gradeNote.hidden, false, 'CONTROL: a first look says it');
    });
    test('…but takes a question that no longer applies down', (t) => {
        load(STEADY_CES, { grade: 'cea', gradeFrom: '50' }, t, NOV_13);
        assert.equal(page.gradePrompt.hidden, false, 'premise: asked');
        _ls.set(SK.grade, 'roster'); _ls.delete(SK.gradeFrom);
        G.loadGradeSetting({ mayAsk: false });
        assert.equal(page.gradePrompt.hidden, true);
    });
});

describe('asSignedInMember: one look-up for one pass, never kept past it', () => {
    test('the member stands for the whole pass, a pass inside it included, and the next look-up asks again', () => {
        who.signInAs(STEADY_CES);
        const answer = G.asSignedInMember(() => {
            who.signInAs(PROMOTED);
            return [G.getLoggedMember()?.name, G.asSignedInMember(() => G.getLoggedMember()?.name)];
        });
        assert.deepEqual(answer, [STEADY_CES, STEADY_CES]);
        assert.equal(G.getLoggedMember()?.name, PROMOTED);
    });
    test('a pass that throws lets go of its member too', () => {
        who.signInAs(STEADY_CES);
        assert.throws(() => G.asSignedInMember(() => { throw new Error('the pass'); }), /the pass/);
        who.signInAs(PROMOTED);
        assert.equal(G.getLoggedMember()?.name, PROMOTED);
    });
});

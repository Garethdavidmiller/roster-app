// @ts-check
// @lane unit
/**
 * paycalc-roster-hint.test.mjs — "Fill from calendar" across an await.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-roster-hint.test.mjs
 *
 * WHAT A WRONG ANSWER COSTS. The single-period fill retries the recorded-changes fetch before it
 * writes (v21.67) — and then writes into WHATEVER FORM IS ON SCREEN and saves it under WHATEVER
 * PERIOD THE SELECT NOW SHOWS. Nothing checked either after the await (72-hour review), so a member
 * who tapped Fill on one payslip and switched to another while the phone was on poor signal had the
 * first payslip's calendar hours written into the second and saved as the second's own. The
 * background fetch (`refreshFromCalendarInBackground`) has carried exactly this guard since v16.69; the tap did not.
 *
 * THE HARNESS. `paycalc-roster-suggestions.js` and `session.js` are mocked for the usual reason —
 * both reach `firebase-client.js`, which imports the SDK from gstatic and cannot load in Node — and
 * the suggestion mock hands back a fetch the test resolves BY HAND, which is the only way to put a
 * period switch inside the await. Everything else (the period grid, the snapshot key, storage
 * through `ls.js`) is the real module over an in-memory `localStorage`.
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { fakeSession } from './lib/fake-session.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const { store: _store } = installMemoryStorage();

const HM_IDS = ['satH', 'satM', 'bhH', 'bhM', 'bhOtH', 'bhOtM', 'otH', 'otM', 'rdwH', 'rdwM', 'sunH', 'sunM', 'boxH', 'boxM'];
/** @type {Record<string, any>} */ let _els = {};
/** A box's classes, as the page's own. */
function classes() {
    const c = new Set();
    return { add: (/** @type {string} */ x) => { c.add(x); }, remove: (/** @type {string} */ x) => { c.delete(x); }, contains: (/** @type {string} */ x) => c.has(x),
        toggle: (/** @type {string} */ x, /** @type {boolean} */ on) => { if (on) c.add(x); else c.delete(x); } };
}
/** A page opened afresh: no row is anybody's yet. */
function setupDom(/** @type {string} */ period) {
    const field = () => ({ value: '', classList: classes() });
    _els = { periodSelect: { value: period }, fillFromRosterBtn: { disabled: false } };
    for (const id of HM_IDS) _els[id] = field();
    // No #rosterHintBar / #rosterHintText: updateRosterHint returns at its first lookup, which keeps
    // this suite about the write, not the hint bar's rendering.
    global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => _els[id] ?? null });
    putOwners(new Map());
}

/** A suggestion a test supplies, or null for the default. @type {null | ((p: any) => any)} */
let _suggestion = null;
/** @type {string} */ let _fetchState = 'base-only';
/** A payslip's OWN state, by period number, where a test sets one; any other answers `_fetchState`,
 *  which stands for whatever the last fetch left — as the real module's no-argument form does. */
const _stateByNum = new Map();
/** @type {number} */ let _fetchCalls = 0;
/** @type {(v: string) => void} */ let _resolveFetch = () => {};
/** Who is signed in — G. Miller unless a test needs a joiner. */
const who = fakeSession(mock, { name: 'G. Miller' });
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: {
        resetOverrides: (/** @type {string} */ state) => { _stateByNum.clear(); _fetchState = state; },
        getOverridesFetchState: (/** @type {any} */ p) => (p && _stateByNum.has(p.num) ? _stateByNum.get(p.num) : _fetchState),
        // Every period's calendar says 5h overtime, tagged with the period so a cross-write is visible —
        // unless a test hands in a suggestion of its own (the rendered-badge tests below).
        getRosterSuggestion: (/** @type {any} */ p) => (_suggestion ? _suggestion(p) : { otH: 5, otM: p.num % 60 }),
        fetchOverridesForPeriod: (/** @type {any} */ p) => {
            _fetchCalls++;
            return new Promise(r => { _resolveFetch = (v) => {
                if (v === 'loaded') { _fetchState = 'loaded'; if (p) _stateByNum.set(p.num, 'loaded'); }
                r(v);
            }; });
        },
    },
});

const { giveRow, isTouched, putOwners, readOwners, noteSavedOwners, snapKey } = await import('../paycalc-row-owner.js');
const { fillFromRoster, _applyRosterSuggestion, updateRosterHint,
    updateJoinerNotice, fillCategoryFromRoster, refreshFromCalendarInBackground } = await import('../paycalc-roster-hint.js');
const { _confBadge } = await import('../paycalc-roster-rows.js');
// The REAL roster array and period grid, for the joiner-notice block (a synthetic joiner is pushed
// for one case and popped straight after).
const { teamMembers } = await import('../roster-data.js');
const { getPeriods } = await import('../paycalc-periods.js');
// The REAL form writer, for the blocks that replay a page load (loadPeriodData's order).
const { writeFormData } = await import('../paycalc-form-data.js');
const { periodKey } = await import('../paycalc-migrations.js');

const A = '60', B = '61';
/** @type {number} */ let _autosaves = 0;
const autosave = () => { _autosaves++; };
/** …and one that lands, as paycalc-payslip-saving.js makes it: the boxes, then the note of whose each is. */
function saveLands() {
    autosave();
    const num = Number(_els.periodSelect.value);
    _store.set(periodKey(num), JSON.stringify(Object.fromEntries(HM_IDS.map(id => [id, Number(_els[id].value) || 0]))));
    noteSavedOwners(num);
}

beforeEach(() => { _store.clear(); _fetchState = 'base-only'; _stateByNum.clear(); _fetchCalls = 0; _autosaves = 0; _suggestion = null; });

describe('fillFromRoster — the period on screen when the fetch returns is the one it was asked for', () => {
    test('switching payslip during the fetch writes NOTHING into the new one', async () => {
        setupDom(A);
        const run = fillFromRoster(autosave);
        _els.periodSelect.value = B;          // the member moves on while the phone waits
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.otH.value, '', "period A's calendar hours were written into B's form");
        assert.equal(_autosaves, 0, "…and saved under B's key");
        assert.equal(localStorage.getItem(snapKey(Number(B))), null, "…and B was marked as calendar-filled");
    });

    test('a fetch the fetch module itself CANCELLED writes nothing either', async () => {
        setupDom(A);
        const run = fillFromRoster(autosave);
        _resolveFetch('cancelled');
        await run;
        assert.equal(_els.otH.value, '');
        assert.equal(_autosaves, 0);
    });

    // A ROW LEFT BLANK IS THE CALENDAR'S AGAIN ONLY ON ITS COMPLETE ANSWER: on the usual pattern alone "nothing was changed", and a row they had emptied came back when the calendar answered.
    for (const [answer, still] of /** @type {const} */ ([['loaded', false], ['base-only', true]])) test(`a row they emptied, then a Fill answered “${answer}”: ${still ? 'still theirs' : 'the calendar’s again'}`, async () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _suggestion = () => ({ satH: 8, satM: 0 });
        for (const cat of ['rdw', 'sat']) giveRow(cat, 'member');
        const run = fillFromRoster(autosave);
        _resolveFetch(answer);
        await run;
        assert.deepEqual([isTouched('rdw'), isTouched('sat')], [still, false]);
    });

    // Newer than the tap: the calendar's 16h went over 3h 15m typed, and saved, while it loaded (audit, 26 Dec 2026).
    for (const answer of ['loaded', 'base-only']) test(`a row typed in while the fill waited (${answer}) stays, and the receipt names it`, async (t) => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintText = statusLine();
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _els.sunH.value = '6'; _els.rdwH.value = '8';
        _suggestion = () => ({ satH: 16, satM: 0, otH: 5, otM: 0, sunH: 0, sunM: 0, rdwH: 8, rdwM: 0, days: [] });
        const run = fillFromRoster(autosave);
        _els.satH.value = '3'; _els.satM.value = '15';
        _els.sunH.value = '7';
        _els.rdwH.value = ''; giveRow('rdw', 'member');   // …and one emptied
        _resolveFetch(answer);
        await run;
        assert.deepEqual([_els.satH.value, _els.satM.value, _els.sunH.value, _els.rdwH.value], ['3', '15', '7', '']);
        assert.ok(isTouched('rdw'), 'handed back to the calendar, the next answer would fill it again');
        assert.equal(_els.otH.value, '5', 'the rest are filled');
        assert.match(_els.rosterHintText.textContent, /✓ Filled Overtime.* · kept what you had for Rostered Saturday/);
        assert.equal(_autosaves, 1);
    });

    test('a calendar that never answers fills the usual pattern, and a late answer cannot call it anything else', async (t) => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const run = fillFromRoster(autosave);
        _fetchState = 'checking';
        t.mock.timers.tick(15_000);
        await run;
        assert.equal(_els.otH.value, '5');
        assert.equal(_fetchState, 'base-only', 'the abandoned read was not cancelled');
    });

    test('the button is disabled while the fetch is in flight, and a second tap starts nothing', async () => {
        setupDom(A);
        const run = fillFromRoster(autosave);
        assert.equal(_els.fillFromRosterBtn.disabled, true, 'the control must say it is busy');
        await fillFromRoster(autosave);        // a second tap during the wait
        assert.equal(_fetchCalls, 1, 'the second tap started a second fill');
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.fillFromRosterBtn.disabled, false, 'the control never came back');
        assert.equal(_autosaves, 1, 'exactly one fill ran');
    });

    test('a hint refresh during the fetch keeps the button busy (paycalc-3-13)', async () => {
        // Any refresh — a keystroke in an hours box calls updateRosterHint — set `disabled` from the
        // calendar alone, so the button read "Fill from calendar" again while a second tap on it was
        // swallowed by the in-flight guard: the enabled control that does nothing.
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintBar = { style: {} };
        _els.rosterRows = { innerHTML: '' };
        const run = fillFromRoster(autosave);
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.disabled, true, 'the refresh re-enabled a button whose taps are swallowed');
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.fillFromRosterBtn.disabled, false, 'and it must come back once the fetch settles');
        assert.equal(_autosaves, 1);
    });

    test('CONTROL: the same payslip still on screen is filled and saved', async () => {
        setupDom(A);
        const run = fillFromRoster(saveLands);
        _resolveFetch('loaded');
        await run;
        assert.equal(String(_els.otH.value), '5');
        // Numerically, because the box SHOWS two digits (polish round 2) — see the block below.
        assert.equal(Number(_els.otM.value), Number(A) % 60);
        assert.equal(_autosaves, 1);
        // The figures filled, row by row, or a reload finds nothing that matches and the gold is lost.
        const snap = JSON.parse(String(localStorage.getItem(snapKey(Number(A)))));
        assert.deepEqual([snap.otH, snap.otM], [5, Number(A) % 60], 'the fill is marked as calendar-sourced');
    });
});

// A FILLED MINUTES BOX READS "00", NOT "0" (polish round 2)
// The calendar fill wrote the engine's number straight in, so 16h showed "16 : 0" beside empty boxes
// reading "0 : 00" (their placeholder). The fix is DISPLAY ONLY — every reader parses the box — so
// this pins both halves: the fill shows two digits, and what it saved is the number, unchanged.
describe('fillFromRoster — the minutes box shows two digits', () => {
    test('a whole-hour fill shows "00" and saves minutes as the number 0', async () => {
        setupDom(A);                            // period 60 → the mock's otM is 60 % 60 = 0
        const run = fillFromRoster(saveLands);
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.otM.value, '00', 'a filled zero-minute box must read "00", not "0"');
        const snap = JSON.parse(String(localStorage.getItem(snapKey(Number(A)))));
        assert.equal(snap.otM, 0, 'the snapshot keeps the NUMBER, not the display text');
    });

    test('a figure of only minutes leaves the hours box blank: a 0 there is one somebody typed', () => {
        setupDom('62');
        _applyRosterSuggestion({ otH: 0, otM: 30 });
        assert.deepEqual([_els.otH.value, _els.otM.value], ['', '30']);
    });

    test('a single-digit minute fill shows a leading zero', async () => {
        setupDom('62');                         // 62 % 60 = 2 → "02"
        const run = fillFromRoster(autosave);
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.otM.value, '02');
    });
});

// THE GOLD COMES BACK ON BOTH HALVES OF A WHOLE-HOUR FILL (48-hour review)
describe('restoring the calendar-fill highlight after a reload', () => {
    test('a whole-hour fill (16h 0m) highlights the MINUTES box too, which writeFormData left blank', () => {
        setupDom('1');
        _store.set(snapKey(1), JSON.stringify({ satH: 16, satM: 0 }));
        // What writeFormData puts in the boxes for a saved 16h 0m: "16", and a BLANK minutes box.
        _els.satH.value = '16';
        _els.satM.value = '';
        readOwners(1);
        assert.ok(_els.satH.classList.contains('roster-suggested'), 'the hours box is gold');
        assert.ok(_els.satM.classList.contains('roster-suggested'), 'and so is the minutes box beside it — "00" never matched a blank');
    });

    test('a sub-hour fill (0h 30m) highlights the HOURS box too, which writeFormData left blank', () => {
        setupDom('1');
        _store.set(snapKey(1), JSON.stringify({ sunH: 0, sunM: 30 }));
        // What writeFormData puts in the boxes for a saved 0h 30m: a BLANK hours box, and "30".
        _els.peerVal = { textContent: '' }; _els.slSkipCheck = { checked: false }; _els.otherAdj = { value: '' };
        writeFormData({ sunH: 0, sunM: 30 });
        assert.deepEqual([_els.sunH.value, _els.sunM.value], ['', '30'], 'premise: a saved 0 hours comes back blank');
        readOwners(1);
        assert.ok(_els.sunM.classList.contains('roster-suggested'), 'the minutes box is gold');
        assert.ok(_els.sunH.classList.contains('roster-suggested'), 'and so is the hours box beside it — String(0) never matched a blank');
    });
});

// ONE PAIR, ONE AUTHOR (whole-app review, Oct 2026)
// The background refresh fills only what the member has not typed — and used to judge that per BOX.
// A payslip saved as RDW 8h 0m reloads as "8" beside a BLANK minutes box (writeFormData writes a
// saved 0 as blank), so a calendar 7h 30m kept the typed 8 and put its 30 in the blank: 8h 30m, a
// figure neither side gave, priced at once and saved by the next unrelated edit. The reviewer saw a
// take-home move £7.96 in the browser. The pair is one figure; if either half was typed, it is theirs.
describe('the background fill treats an hours box and its minutes box as ONE figure', () => {
    /** Fields with a working classList, so "typed" vs "gold" is real. */
    function gold() {
        setupDom('1');
    }
    const CAL = { rdwH: 7, rdwM: 30 };

    test('typed hours beside a blank minutes box (a saved 8h 0m) take NOTHING from the calendar', () => {
        gold();
        _els.rdwH.value = '8';
        _applyRosterSuggestion(CAL);
        assert.equal(_els.rdwH.value, '8');
        assert.equal(_els.rdwM.value, '', 'the calendar\'s 30 went into the blank half of a typed 8h 0m — priced as 8h 30m');
    });

    test('typed minutes beside a blank hours box take nothing either', () => {
        gold();
        _els.rdwM.value = '45';
        _applyRosterSuggestion(CAL);
        assert.equal(_els.rdwH.value, '', 'the calendar\'s 7 joined a typed 45 minutes — 7h 45m');
        assert.equal(_els.rdwM.value, '45');
    });

    // A RECORD THAT MOVED CATEGORY IS NOT COUNTED TWICE (review, 20 Nov 2026). A payslip filled before
    // v26.41 holds a swapped bank holiday as Bank Holiday Overtime (gold, from the calendar); the
    // calendar now gives the same hours as Bank Holiday Rostered. Kept, the old gold figure doubled it.
    test('a gold figure the calendar no longer gives is cleared on COMPLETE data — the moved hours are not counted twice', () => {
        gold();
        _els.bhOtH.value = '8'; giveRow('bhOt', 'calendar');   // restored gold from the snapshot
        const moved = { bhH: 8, bhM: 0, bhOtH: 0, bhOtM: 0 };
        _applyRosterSuggestion(moved, false, { clearZeros: true });
        assert.equal(_els.bhH.value, '8', 'the new box fills');
        assert.equal(_els.bhOtH.value, '', 'the old box kept the same 8 hours — counted twice');
        assert.equal(_els.bhOtH.classList.contains('roster-suggested'), false);
    });

    test('…never on incomplete data, and never a figure somebody typed, in any box of the pair', () => {
        gold();
        _els.bhOtH.value = '8'; giveRow('bhOt', 'calendar');
        _applyRosterSuggestion({ bhH: 8, bhM: 0, bhOtH: 0, bhOtM: 0 });               // base-only / cached: no clearZeros
        assert.equal(_els.bhOtH.value, '8', 'cleared on data that may be missing exactly these hours');
        gold();
        _els.bhOtH.value = '8';                                                   // typed: not gold
        _applyRosterSuggestion({ bhOtH: 0, bhOtM: 0 }, false, { clearZeros: true });
        assert.equal(_els.bhOtH.value, '8', 'typed overtime was destroyed');
        gold();
        _els.rdwH.value = '7'; _els.rdwM.value = '15'; giveRow('rdw', 'member');   // the calendar's 7h, its minutes typed
        _applyRosterSuggestion({ rdwH: 0, rdwM: 0 }, true, { clearZeros: true });
        assert.deepEqual([_els.rdwH.value, _els.rdwM.value], ['7', '15'], 'a pair with a typed half is the member\'s');
    });

    test('a pair the member never typed is still filled, and a gold pair is still refreshed', () => {
        gold();
        _applyRosterSuggestion(CAL);
        assert.equal(_els.rdwH.value, '7');
        assert.equal(_els.rdwM.value, '30');
        _applyRosterSuggestion({ rdwH: 6, rdwM: 15 });
        assert.equal(_els.rdwH.value, '6', 'a calendar-filled pair follows the calendar');
        assert.equal(_els.rdwM.value, '15');
    });
});

// A DEFAULT IS NEVER DRESSED AS A RECORD (paycalc.md, invariant 1)
// The suggestion engine flags the buckets holding a default; this is what the member then reads.
// The 7h Training-day default on a bank holiday (owner, 7 Nov 2026) arrives in the `bh` bucket,
// where an unflagged row carries no badge at all and so reads as a figure taken from the roster.
describe('the estimate badge', () => {
    test('an 8h default says so', () => {
        assert.deepEqual(_confBadge('rdw', true, 8), { text: 'Includes an 8h estimate \u2014 check', cls: 'conf-possible' });
    });
    test('the 7h Training-day default says so too, on a row that otherwise carries no badge', () => {
        assert.deepEqual(_confBadge('bh', false, 7), { text: 'Includes a 7h estimate \u2014 check', cls: 'conf-possible' });
        assert.equal(_confBadge('bh', false, 0), null, 'unflagged, the base bank-holiday row has no badge — which is why the flag matters');
    });
});

// THE CALL SITE, not only the helper (test audit, 7 Nov 2026). The two tests above call _confBadge
// directly, so the render could stop passing the 7h flag — `s.defaulted7h?.[r.cat] ? 7 : 0` dropped
// from the call — with this file green, and the bank-holiday row would read as a figure off the roster.
describe('the estimate badge reaches the rendered row', () => {
    /** Render the hint for payslip A with this suggestion, and return the rows' HTML. */
    function render(/** @type {any} */ suggestion) {
        setupDom(A);
        _els.rosterHintBar = { style: {} };
        _els.rosterRows = { innerHTML: '' };
        _suggestion = () => suggestion;
        updateRosterHint();
        return String(_els.rosterRows.innerHTML);
    }

    test('a 7h Training-day default on a bank holiday is labelled as an estimate', () => {
        const html = render({ bhH: 7, bhM: 0, bhCount: 1, bhFromOv: false, defaulted7h: { bh: true }, defaulted8h: {} });
        assert.match(html, /data-cat="bh"/, 'premise: the bank-holiday row rendered');
        assert.match(html, /Includes a 7h estimate/, 'the default was drawn as if the roster said so');
    });

    // A row names the Hours box it fills in that box's own words and emoji (whole-app review, 24 Nov 2026):
    // "RDW" and "BH overtime" were not the Hours card's titles, and 🏦 is the ? panel's pension.
    test('the rows wear the Hours rows\' titles and emoji', () => {
        const html = render({ rdwH: 8, rdwM: 0, rdwCount: 1, bhH: 7, bhM: 0, bhCount: 1, bhOtH: 2, bhOtM: 0, bhOtCount: 1,
            defaulted8h: {}, defaulted7h: {} });
        assert.match(html, /<span class="roster-row-label">Rest Day Working<\/span>/);
        assert.match(html, /<span class="roster-row-label">Bank Holiday Overtime<\/span>/);
        assert.doesNotMatch(html, /🏦/, 'a bank holiday row wore the pension emoji');
        assert.equal((html.match(/🏛️/g) ?? []).length, 2, 'both bank holiday rows wear the Hours rows\' 🏛️');
    });

    test('an 8h RDW default is labelled too', () => {
        const html = render({ rdwH: 8, rdwM: 0, rdwCount: 1, defaulted8h: { rdw: true }, defaulted7h: {} });
        assert.match(html, /data-cat="rdw"/, 'premise: the RDW row rendered');
        assert.match(html, /Includes an 8h estimate/);
    });

    // paycalc-3-2. The two cases above render with BLANK boxes — and that is not what a member sees:
    // the page applies the suggestion by itself on view, so the row they read is the MATCHED one, and
    // that state dropped the badge: "RDW 8h 1 day ✓" over a take-home holding 8 hours nobody recorded.
    // The badge is a statement about the figure, not about the mismatch.
    /** Apply `suggestion` as the page does on view, then render; return the rows' HTML. `saved`, when given, is what
     *  storage holds for the payslip — nothing, as on a first view, unless a test saves it. */
    function renderApplied(/** @type {any} */ suggestion, /** @type {any} */ saved = null) {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintBar = { style: {} };
        _els.rosterRows = { innerHTML: '' };
        if (saved) _store.set(periodKey(Number(A)), JSON.stringify(saved));
        _suggestion = () => suggestion;
        _applyRosterSuggestion(suggestion);
        updateRosterHint();
        return String(_els.rosterRows.innerHTML);
    }

    test('the estimate badge stays on the row once the estimate is in the boxes — saved or not', () => {
        const rdwS = { rdwH: 8, rdwM: 0, rdwCount: 1, defaulted8h: { rdw: true }, defaulted7h: {} };
        const rdw = renderApplied(rdwS);
        assert.match(rdw, /roster-row--unsaved/, 'premise: on view the figure is counted and not saved');
        assert.match(rdw, /Includes an 8h estimate/, 'an unsaved row dressed the 8h default as a record');
        assert.match(renderApplied(rdwS, { rdwH: 8, rdwM: 0 }), /roster-row--matched[^]*Includes an 8h estimate/,
            'a matched row dressed the 8h default as a record');
        const bhS = { bhH: 7, bhM: 0, bhCount: 1, bhFromOv: false, defaulted7h: { bh: true }, defaulted8h: {} };
        const bh = renderApplied(bhS, { bhH: 7, bhM: 0 });
        assert.match(bh, /roster-row--matched/);
        assert.match(bh, /Includes a 7h estimate/, 'a matched row dressed the 7h default as a record');
    });

    test('CONTROL: a matched, SAVED row with no default stays the calm ✓, with no chip', () => {
        const html = renderApplied({ rdwH: 7, rdwM: 30, rdwCount: 1, defaulted8h: {}, defaulted7h: {} }, { rdwH: 7, rdwM: 30 });
        assert.match(html, /roster-row--matched/);
        assert.doesNotMatch(html, /conf-badge|roster-row-unsaved/, 'only an ESTIMATE is worth repeating on a row that matches');
    });

    // THE FOURTH TILE (owner's call 1, 19 Dec 2026). The calendar's figure in the boxes, counted in the £ and saved
    // nowhere, read "✓ matches your calendar" — the same as a figure the member had kept. It now says so, from the
    // one derivation the boxes' dashed edge and the save line use (paycalc-calendar-figures.js).
    test('a calendar figure on screen and not saved is "Suggested, not saved", and selecting it saves it', () => {
        const html = renderApplied({ rdwH: 7, rdwM: 30, rdwCount: 1, defaulted8h: {}, defaulted7h: {} });
        assert.match(html, /class="roster-row roster-row--unsaved"/);
        assert.match(html, /Suggested, not saved/);
        assert.match(html, /select to save the figures from your calendar/, 'the row\'s name says what selecting it does');
        assert.doesNotMatch(html, /roster-cat-match/, 'no ✓: nothing is kept yet');
    });

    test('a saved figure the calendar has since changed is not the fourth tile while the box shows the old one', () => {
        // Storage holds 8h; the calendar now says 7h 30m and the box still shows the member's saved 8 (not gold).
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' } });
        _store.set(periodKey(Number(A)), JSON.stringify({ rdwH: 8, rdwM: 0 }));
        _els.rdwH.value = '8';
        _suggestion = () => ({ rdwH: 7, rdwM: 30, rdwCount: 1, defaulted8h: {}, defaulted7h: {} });
        updateRosterHint();
        assert.match(String(_els.rosterRows.innerHTML), /roster-row--differs/);
        // …and the row sets the two figures side by side: the member's as entered, the calendar's as the
        // calendar's. With the entered figure printed under "Calendar:" too, the class above still matched.
        assert.match(String(_els.rosterRows.innerHTML), /<span class="roster-row-total">8h entered<\/span>/);
        assert.match(String(_els.rosterRows.innerHTML), /<span>Calendar: 7h\u00a030m<\/span>/);
    });

    // The row read the boxes with a parseInt of its own: "7h30" was a green ✓ against 7h while the price read nothing.
    test('a box that cannot be read matches nothing, as it prices nothing', () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' } });
        _els.rdwH.value = '7h30';
        _suggestion = () => ({ rdwH: 7, rdwM: 0, rdwCount: 1, defaulted8h: {}, defaulted7h: {} });
        updateRosterHint();
        assert.match(String(_els.rosterRows.innerHTML), /roster-row--differs/);
        assert.doesNotMatch(String(_els.rosterRows.innerHTML), /matches your calendar/);
        assert.match(String(_els.rosterRows.innerHTML), /<span class="roster-row-total">0m entered<\/span>/, 'a box that cannot be read says nothing of none');
        _els.rdwH.value = '0';
        updateRosterHint();
        assert.match(String(_els.rosterRows.innerHTML), /<span class="roster-row-total">None entered<\/span>/, 'a typed 0 stays, and “0m entered” is no way to say it');
    });
});

// THE FILL'S RECEIPT NEVER OFFERS AN UNDO THERE IS NOT (paycalc-3-11)
// It used to end 'select "Clear all entries" to undo'. That button empties the WHOLE payslip — the
// overtime typed from notes, a correction, a pension, the payslip check — and the figures a Replace
// overwrote do not come back. A member who followed the receipt lost more than the fill.
describe('the fill receipt says what happened, and nothing it cannot do', () => {
    beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); });
    afterEach(() => { mock.timers.reset(); });

    test('a fill names what it filled, and does not send the member to "Clear all entries"', async () => {
        setupDom(A);
        _els.rosterHintText = statusLine();
        _fetchState = 'loaded';                 // the recorded changes are in: no retry fetch
        await fillFromRoster(autosave);
        const said = _els.rosterHintText.textContent;
        assert.match(said, /Filled Overtime/, 'premise: the receipt was written');
        assert.doesNotMatch(said, /Clear all entries|undo/i, 'the receipt offers an undo that wipes the whole payslip');
    });

    // paycalc-3-14. The receipt replaced the hint in a plain paragraph for four seconds, so a screen
    // reader heard nothing of what a fill did — and "Nothing to fill" changed nothing else on the page,
    // so that press met silence. It is also written to a status region of its own: the hint paragraph
    // itself is rewritten on every refresh, and as a live region it would talk over the member.
    test('…and says it to a screen reader too, through a status region of its own', async () => {
        setupDom(A);
        _els.rosterHintText = statusLine();
        _els.rosterFillStatus = statusLine();
        _fetchState = 'loaded';
        await fillFromRoster(autosave);
        assert.match(_els.rosterFillStatus.textContent, /Filled Overtime/, 'the fill was never announced');
        mock.timers.tick(8000);
        assert.equal(_els.rosterFillStatus.textContent, '', 'cleared with the receipt, so the next fill is news');
    });

    // "REPLACE" REPLACES ONLY ON COMPLETE DATA (Pay review, 22 Dec 2026). With the tap's retry refused the fill was the
    // usual pattern's, written over a typed 8h Saturday (the other was leave) under a receipt that read "✓ Filled".
    test('a fill from the usual pattern alone keeps the member\'s figures, typed or saved, and the receipt says both', async () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintText = statusLine();
        _els.satH.value = '8';                                                   // typed
        _els.bhH.value = '7'; giveRow('bh', 'calendar');        // the calendar's, and saved
        _store.set(periodKey(Number(A)), JSON.stringify({ bhH: 7, bhM: 0 }));
        _store.set(snapKey(Number(A)), JSON.stringify({ bhH: 7, bhM: 0 }));
        _els.sunH.value = '8'; giveRow('sun', 'calendar');      // suggested on view, saved nowhere
        _suggestion = () => ({ satH: 16, satM: 0, sunH: 8, sunM: 55, bhH: 14, bhM: 0, days: [] });
        const run = fillFromRoster(autosave);
        _resolveFetch('base-only');
        await run;
        assert.deepEqual([_els.satH.value, _els.bhH.value], ['8', '7'], 'the usual pattern replaced figures typed or saved');
        assert.deepEqual([_els.sunH.value, _els.sunM.value], ['8', '55'], 'a suggestion nothing had saved is still written');
        assert.equal(JSON.parse(String(localStorage.getItem(snapKey(Number(A))))).bhH, 7, 'a kept figure\'s snapshot moved');
        assert.equal(_els.rosterHintText.textContent, '✓ Filled Sunday Working from your usual pattern only — recorded shift '
            + 'changes couldn’t be loaded (check your connection) · kept what you had for Rostered Saturday + Bank Holiday Rostered');
        const again = fillFromRoster(autosave);                                  // CONTROL: the changes load, and Replace replaces
        _resolveFetch('loaded');
        await again;
        assert.deepEqual([_els.satH.value, _els.bhH.value], ['16', '14']);
    });

    test('a retry that never answers does not hold the button for ever: after 15 seconds the usual pattern is filled', async () => {
        setupDom(A);
        const run = fillFromRoster(autosave);                                    // the mock's fetch is never resolved
        assert.equal(_els.fillFromRosterBtn.disabled, true);
        mock.timers.tick(15000);
        await run;
        assert.equal(_els.fillFromRosterBtn.disabled, false, 'the button never came back');
        assert.deepEqual([String(_els.otH.value), _autosaves], ['5', 1], 'and nothing was filled');
    });

    test('the status region is in the page, and the hint paragraph is not live', async () => {
        const { readFileSync } = await import('node:fs');
        const page = readFileSync(new URL('./paycalc.html', REPO_ROOT_URL), 'utf8');
        const region = /<[^>]*id="rosterFillStatus"[^>]*>/.exec(page);
        assert.ok(region, '#rosterFillStatus is missing from paycalc.html');
        assert.match(region[0], /role="status"/);
        assert.doesNotMatch(/<[^>]*id="rosterHintText"[^>]*>/.exec(page)?.[0] ?? '', /aria-live|role="status"/,
            'the hint is rewritten on every refresh — live, it would talk over the member');
    });
});

// paycalc-3-14, the second half. A row fill re-renders the rows, and `innerHTML` destroys the
// button that had focus — so a keyboard member who pressed Enter on a category was dropped on the
// page body. Focus goes back to the same category's new row.
describe('filling one row from the keyboard keeps the keyboard on that row', () => {
    test('focus moves to the re-rendered row, not to the page', () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintBar = { style: {} };
        /** @type {any} */ let focused = null;
        /** A rows container that rebuilds its buttons on every innerHTML write, like the page's. */
        const rows = {
            _html: '', /** @type {any[]} */ buttons: [],
            set innerHTML(/** @type {string} */ h) {
                this._html = h;
                this.buttons = [...h.matchAll(/data-cat="(\w+)"/g)].map(m => ({
                    cat: m[1], getAttribute: (/** @type {string} */ a) => (a === 'data-cat' ? m[1] : null),
                    closest() { return this; }, focus() { focused = this; },
                }));
            },
            get innerHTML() { return this._html; },
            contains: (/** @type {any} */ el) => rows.buttons.includes(el),
            querySelector: (/** @type {string} */ sel) => rows.buttons.find(b => sel === `[data-cat="${b.cat}"]`) ?? null,
        };
        _els.rosterRows = rows;
        _suggestion = () => ({ rdwH: 8, rdwM: 0, rdwCount: 1, satH: 7, satM: 30, satCount: 1, defaulted8h: {}, defaulted7h: {} });
        updateRosterHint();
        const before = rows.buttons.find(b => b.cat === 'rdw');
        assert.ok(before, 'premise: the RDW row rendered');
        /** @type {any} */ (global.document).activeElement = before;          // the keyboard is on it
        fillCategoryFromRoster('rdw', autosave);                               // …and Enter fills it
        assert.notEqual(rows.buttons.find(b => b.cat === 'rdw'), before, 'premise: the row was rebuilt');
        assert.equal(focused?.cat, 'rdw', 'focus fell to the page body');
    });
});

// FILLING ONE ROW WRITES THAT ROW, SAVES IT, AND MARKS IT AS THE CALENDAR'S (test audit, 22 Dec 2026)
// The test above is about where the keyboard lands; nothing read what the tap WROTE. With the hours and
// minutes swapped into each other's boxes, the save never called, or the snapshot never written, every
// test of this file passed.
describe('filling one row from the calendar', () => {
    test('writes that row\'s hours and minutes, gold, saves once, and is noted beside the calendar\'s other rows', () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _suggestion = () => ({ rdwH: 8, rdwM: 5, rdwCount: 1, satH: 7, satM: 30, satCount: 1, defaulted8h: {}, defaulted7h: {} });
        _els.sunH.value = '6'; _els.sunM.value = '20'; giveRow('sun', 'calendar');   // a row filled earlier
        fillCategoryFromRoster('rdw', saveLands);
        assert.deepEqual([_els.rdwH.value, _els.rdwM.value], ['8', '05']);
        assert.deepEqual([_els.rdwH.classList.contains('roster-suggested'), _els.rdwM.classList.contains('roster-suggested')], [true, true]);
        assert.deepEqual([_els.satH.value, _els.satM.value], ['', ''], 'a row nobody tapped was filled');
        assert.equal(_autosaves, 1, 'the tap is the explicit act that saves the figure');
        assert.deepEqual(JSON.parse(String(localStorage.getItem(snapKey(Number(A))))), { sunH: 6, sunM: 20, rdwH: 8, rdwM: 5 },
            'the snapshot is how a reload knows this saved figure is the calendar\'s');
    });
});

// THE JOINER NOTICE APPEARS ONLY WHEN SOMETHING WAS SCALED (paycalc-3-12)
// A member who starts on the Monday after a period's opening Sunday works a whole period by the
// pay count (28 of 28), so nothing is pro-rated — and the notice said so as if it were news:
// "contracted hours 140 of 140, London Allowance and pension contribution scaled to 28 of 28 days".
describe('the joiner notice', () => {
    /** Sign in as a synthetic joiner starting on `startDate`, and run the notice for period `num`. */
    function noticeFor(/** @type {Date} */ startDate, /** @type {number} */ num, /** @type {object} */ fields = {}) {
        const p = getPeriods().find((/** @type {any} */ x) => x.num === num);
        teamMembers.push({ name: 'X. Joiner', role: 'CEA', currentWeek: 3, rosterType: 'main', startDate, ...fields });
        who.signInAs('X. Joiner');
        try {
            setupDom(String(num));
            _els.joinerNotice = { style: {}, textContent: '' };
            updateJoinerNotice(p);
            return { shown: _els.joinerNotice.style.display !== 'none', text: _els.joinerNotice.textContent };
        } finally {
            teamMembers.pop();
            who.signInAs('G. Miller');
        }
    }
    const P52 = 52;   // 3 May – 30 May 2026: opens on Sunday 3 May

    test('a start the pay counts as the whole period says nothing about scaling', () => {
        const r = noticeFor(new Date(2026, 4, 4), P52);           // Monday 4 May
        assert.equal(r.shown, false, `it announced a pro-rate that changed nothing: "${r.text}"`);
    });

    // A payslip WHOLLY before the start (periods audit G5): a joiner sees their join year's earlier payslips, and
    // without its guard the notice read "scaled to 0 of 28 days" (or a negative count) on one that was never theirs. Hidden,
    // the £0.00 above looked like a fault, so the date is given (whole-app audit, 22 Dec 2026).
    for (const [today, says] of /** @type {const} */ ([['2026-06-20', 'start'], ['2026-08-01', 'started']])) test(`a payslip wholly before the start date gives the date, and no scaling: on ${today}, "You ${says}"`, (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(`${today}T12:00:00`) });
        const r = noticeFor(new Date(2026, 6, 6), P52);
        assert.equal(r.shown, true);
        assert.match(r.text, new RegExp(`^📅 You ${says} on 6 July 2026, after the dates this payslip covers`));
        assert.doesNotMatch(r.text, /of 28 days/, `a pre-start payslip explained a pro-rate: "${r.text}"`);
    });

    test('CONTROL: a part-period start still explains the scaling', () => {
        const r = noticeFor(new Date(2026, 4, 18), P52);          // Monday 18 May
        assert.equal(r.shown, true);
        assert.match(r.text, /scaled to \d+ of 28 days/);
        assert.doesNotMatch(r.text, /28 of 28/);
    });

    // THE FIGURES IN THE SENTENCE (test audit, 22 Dec 2026). The control above accepts any day count, and
    // nothing read the hours: "contracted hours 140 of 140" beside a pro-rated payslip, or a day count one
    // out, passed. Hand-worked, as the pay factor counts it (paycalc-calc.js → calcProRateFactor: one more
    // than the calendar days from the start to the cut-off, the count the one joining payslip on record
    // was paid by): Mon 18 May to Sat 30 May is 13 days, so 14 of the payslip's 28; and a CEA's 140
    // contracted hours × 14/28 = 70.
    test('a part-period start gives the hours and the days the payslip is scaled to', () => {
        const r = noticeFor(new Date(2026, 4, 18), P52);
        assert.equal(r.text, '📅 You joined on 18 May 2026. For this period: contracted hours 70 of 140, '
            + 'London Allowance and pension contribution scaled to 14 of 28 days.');
    });

    test('a member returning from secondment is not pro-rated, so the notice says nothing', () => {
        // `noProRate` (docs/PAYCALC_REFERENCE.md → "Members with startDate"): the same start, paid in full.
        const r = noticeFor(new Date(2026, 4, 18), P52, { noProRate: true });
        assert.equal(r.shown, false, `it announced a scaling the pay does not apply: "${r.text}"`);
    });
});

/** A status line as setStatus writes one: a hidden glyph, then the words. */
function statusLine() {
    /** @type {any[]} */ const parts = [];
    return {
        className: '',
        get textContent() { return parts.map(p => p.textContent ?? p.data ?? '').join(''); },
        set textContent(v) { parts.length = 0; if (v) parts.push({ textContent: String(v) }); },
        appendChild(/** @type {any} */ c) { parts.push(c); return c; },
        ownerDocument: { createElement: () => ({ textContent: '', setAttribute() {} }), createTextNode: (/** @type {string} */ t) => ({ data: t }) },
    };
}

/** An <input> as the page has one: `value` is always a string, and its classList works. */
function input() {
    let v = '';
    return {
        get value() { return v; }, set value(x) { v = String(x); },
        classList: classes(),
    };
}

// THE SNAPSHOT DESCRIBES WHAT IS SAVED (paycalc-3-1)
// The snapshot is how a reload knows which SAVED figures came from the calendar (and so may follow
// it). The background refresh on view is display-only — it puts the calendar's latest figure in the
// box and saves nothing — but it used to rewrite the snapshot anyway. So a payslip filled at 8h of
// RDW, whose calendar later said 16h, showed 16 on one visit and, on the next, compared the saved 8
// against a snapshot of 16, decided the 8 was hand-typed, and kept it: 8 at 1.25x one visit, 16 the
// visit before, with nothing typed in between. Each visit below is loadPeriodData's order — the real
// writeFormData, the restore, then the fetch callback's display-only apply with no autosave.
describe('the background refresh never moves the snapshot of a saved figure', () => {
    /** A page load of payslip `pNum` holding `blob`, then the background refresh with `calendar`. */
    function visit(/** @type {number} */ pNum, /** @type {any} */ blob, /** @type {any} */ calendar) {
        setupDom(String(pNum));
        for (const id of HM_IDS) _els[id] = input();
        _els.peerVal = { textContent: '' }; _els.slSkipCheck = { checked: false }; _els.otherAdj = { value: '' };
        writeFormData(blob);
        readOwners(pNum);
        _applyRosterSuggestion(calendar);
        return { rdw: _els.rdwH.value, gold: _els.rdwH.classList.contains('roster-suggested') };
    }
    const snapOf = (/** @type {number} */ n) => JSON.parse(String(localStorage.getItem(snapKey(n))));

    test('a filled figure whose calendar later changes reads the same on every visit', () => {
        _store.set(snapKey(58), JSON.stringify({ rdwH: 8, rdwM: 0 }));     // pressed Fill at 8h
        const saved = { rdwH: 8, rdwM: 0 };
        const calendar = { rdwH: 16, rdwM: 0 };                             // a second RDW recorded since
        const first = visit(58, saved, calendar);
        const second = visit(58, saved, calendar);
        assert.deepEqual(first, { rdw: '16', gold: true }, 'premise: the calendar-linked figure follows the calendar');
        assert.deepEqual(second, first, 'the next visit read the saved 8 as typed and showed it instead');
        assert.equal(snapOf(58).rdwH, 8, 'viewing rewrote the snapshot of a figure nothing saved');
    });

    test('a visit with no signal does not strip a saved figure of its calendar link', () => {
        _store.set(snapKey(58), JSON.stringify({ satH: 8, satM: 0, rdwH: 8, rdwM: 0 }));
        const saved = { satH: 8, satM: 0, rdwH: 8, rdwM: 0 };
        visit(58, saved, { satH: 8, satM: 0, rdwH: 0, rdwM: 0 });          // base pattern only: no RDW
        assert.deepEqual(visit(58, saved, { satH: 8, satM: 0, rdwH: 16, rdwM: 0 }), { rdw: '16', gold: true },
            'one visit with no signal turned a calendar figure into a typed one for good');
    });

    // VIEWING WRITES NOTHING (17 Nov 2026). The refresh used to add the pairs it filled from blank to
    // the snapshot — pay data written on a look: a new phone grew "Roster-suggested figures" in the
    // backup card a second after a blank payslip opened, and the next restore asked about it.
    test('viewing a blank payslip writes nothing at all — not even the snapshot', () => {
        assert.deepEqual(visit(58, {}, { rdwH: 8, rdwM: 0, sunH: 7, sunM: 30 }), { rdw: '8', gold: true },
            'premise: the calendar fills the blank boxes, gold');
        assert.deepEqual([..._store.keys()], [], 'a look wrote pay data to this device');
    });

    test('CONTROL: a figure the refresh fills from blank, then saved by the member, stays linked', () => {
        // Implicit acceptance (paycalc.md): typing anything else saves the gold figures with it —
        // autosave writes the payslip and then `noteSavedOwners` records the gold pairs it saved.
        assert.deepEqual(visit(58, {}, { rdwH: 8, rdwM: 0 }), { rdw: '8', gold: true });
        _els.otH.value = '2';                                               // the member types somewhere else…
        const savedByAutosave = { rdwH: 8, rdwM: 0, otH: 2, otM: 0 };     // …and autosave saves the form
        _store.set(periodKey(58), JSON.stringify(savedByAutosave));
        noteSavedOwners(58);
        assert.deepEqual(visit(58, savedByAutosave, { rdwH: 16, rdwM: 0 }), { rdw: '16', gold: true },
            'a figure the member accepted lost its calendar link');
    });

    // The save's own half: `noteSavedOwners`, which the coordinator's autosave calls once it
    // has written the payslip. A REFRESHED figure (8h saved, 16h shown) that the member then saves by
    // typing somewhere else must stay linked — the display-only refresh no longer records it.
    test('a refreshed figure the member saves keeps its calendar link, through the save', () => {
        _store.set(snapKey(58), JSON.stringify({ rdwH: 8, rdwM: 0 }));
        assert.deepEqual(visit(58, { rdwH: 8, rdwM: 0 }, { rdwH: 16, rdwM: 0 }), { rdw: '16', gold: true });
        _els.otH.value = '3';                                               // the member types overtime…
        const saved = { rdwH: 16, rdwM: 0, otH: 3, otM: 0 };              // …and autosave saves the form
        _store.set(periodKey(58), JSON.stringify(saved));
        noteSavedOwners(58);
        assert.deepEqual(snapOf(58), { rdwH: 16, rdwM: 0 }, 'the snapshot must name exactly the gold figures saved');
        assert.deepEqual(visit(58, saved, { rdwH: 24, rdwM: 0 }), { rdw: '24', gold: true },
            'the saved 16 came back as typed, and stopped following the calendar');
        assert.equal(_els.otH.value, '3', 'and the typed overtime is never treated as the calendar\'s');
    });

    test('a saved figure the member typed is never recorded as the calendar\'s', () => {
        setupDom('58');
        for (const id of HM_IDS) _els[id] = input();
        _els.rdwH.value = '8'; giveRow('rdw', 'calendar');
        _els.satH.value = '7';                                              // typed: no gold
        _store.set(snapKey(58), JSON.stringify({ satH: 7, satM: 0 }));     // a stale entry from an old fill
        _store.set(periodKey(58), JSON.stringify({ rdwH: 8, rdwM: 0, satH: 7, satM: 0 }));
        noteSavedOwners(58);
        assert.deepEqual(snapOf(58), { rdwH: 8, rdwM: 0 }, 'a typed 7h of Saturday would follow the calendar on the next visit');
    });
});

// "It wasn't short after all" put December's Rest Day Working down to the 4h the payslip printed. The calendar's 8h 00m had filled it, so the blank minutes
// matched: the pair was half gold, the next save called 4h the calendar's, and the visit after that put 8h back.
test('a pair the member corrected is theirs whole, though one of its boxes still says what the calendar did', () => {
    setupDom('58');
    for (const id of HM_IDS) _els[id] = input();
    _store.set(snapKey(58), JSON.stringify({ rdwH: 8, rdwM: 0, satH: 7, satM: 30 }));
    _store.set(periodKey(58), JSON.stringify({ rdwH: 4, rdwM: 0, satH: 7, satM: 30 }));
    Object.assign(_els.rdwH, { value: '4' }); Object.assign(_els.satH, { value: '7' }); Object.assign(_els.satM, { value: '30' });
    readOwners(58);
    const gold = () => ['rdwH', 'rdwM', 'satH', 'satM'].filter(id => _els[id].classList.contains('roster-suggested'));
    assert.deepEqual(gold(), ['satH', 'satM']);
    noteSavedOwners(58);
    assert.deepEqual(JSON.parse(_store.get(snapKey(58)) ?? '{}'), { satH: 7, satM: 30 }, 'and the next save keeps it theirs');
});

// OWNER'S DECISION (22 Dec 2026, asked again 27 Dec 2026; DECISIONS.md → "Fill from calendar"): a suggestion the member emptied is
// offered again on the next visit, in gold and unsaved. An audit made it stay empty for three releases (v31.35 to v31.38).
test('a suggestion the member emptied comes back gold on the next visit, and is not saved', async () => {
    setupDom('58');
    for (const id of HM_IDS) _els[id] = input();
    _suggestion = () => ({ satH: 16, satM: 50, sunH: 17, sunM: 25 }); _fetchState = 'loaded'; _stateByNum.clear();
    const saved = JSON.stringify({ satH: 0, satM: 0, sunH: 0, sunM: 0 });
    _store.set(periodKey(58), saved);
    noteSavedOwners(58);
    const done = refreshFromCalendarInBackground(/** @type {any} */ ({ num: 58 }), 'A', { calculate: () => {}, loadWasCorrupt: () => false });
    _resolveFetch('loaded');
    await done;
    assert.deepEqual([_els.satH.value, _els.satM.value, _els.sunH.value], ['16', '50', '17']);
    assert.ok(_els.satH.classList.contains('roster-suggested'), 'gold: a suggestion, not theirs');
    assert.equal(_store.get(periodKey(58)), saved, 'nothing is saved until the member acts');
});

// …and a 0 they TYPED is a figure (owner, 2 Jan 2027): the calendar leaves it, whoever answers and however fast, until they ask for the calendar's own.
test('a 0 the member typed is still 0 on the next visit, and Replace still gives the calendar’s', async () => {
    for (const answer of ['loaded', 'cached']) {
        setupDom('58');
        for (const id of HM_IDS) _els[id] = input();
        _suggestion = () => ({ satH: 16, satM: 50, sunH: 17, sunM: 25 }); _fetchState = answer === 'loaded' ? 'loaded' : 'base-only'; _stateByNum.clear();
        _els.peerVal = { textContent: '' }; _els.slSkipCheck = { checked: false }; _els.otherAdj = { value: '' };
        writeFormData({ sunNone: true }); readOwners(58);   // as the payslip's load leaves it
        const done = refreshFromCalendarInBackground(/** @type {any} */ ({ num: 58 }), 'A', { calculate: () => {}, loadWasCorrupt: () => false });
        _resolveFetch(answer);
        await done;
        assert.deepEqual([_els.satH.value, _els.sunH.value, _els.sunM.value], ['16', '0', ''], answer);
        assert.equal(_els.sunH.classList.contains('roster-suggested'), false, answer);
    }
    _fetchState = 'loaded';
    await fillFromRoster(saveLands);
    assert.equal(_els.sunH.value, '17', 'Replace with calendar values is an explicit act');
    _els.sunH.value = '0'; _els.sunM.value = ''; giveRow('sun', 'member'); _suggestion = () => ({ satH: 9, satM: 0, sunH: 0, sunM: 0 });
    assert.deepEqual(_applyRosterSuggestion(_suggestion(), true, { clearZeros: true }).cleared, [], 'the calendar has none too: nothing to clear, or to say was cleared');
    assert.equal(_els.sunH.value, '0');
});

// THE CARD AND THE FILL ASK ABOUT THEIR OWN PAYSLIP (the paycalc-2-8 lead)
// While the year fill runs, the suggestion module's last fetch is another payslip's — so a bare
// "loaded" was THAT payslip's answer. The payslip on screen then skipped its own fetch, priced itself
// without its recorded changes (a worked Sunday back to its base hours), cleared what the other
// payslip's map called zero, and saved. Every state read here names the payslip on screen; the mock
// answers a named payslip from `_stateByNum`, and the bare form from `_fetchState`, the last fetch.
describe('the card and the fill ask about the payslip on screen, not the last one fetched', () => {
    beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); });
    afterEach(() => { mock.timers.reset(); });

    /** The card as updateRosterHint draws it, over a calendar answer `s` for the payslip on screen. */
    function card(/** @type {any} */ s) {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' },
            rosterStateBadge: statusLine(), rosterHintText: { textContent: '' } });
        _suggestion = () => s;
    }
    const NONE_SPECIAL = { days: [], satH: 0, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0,
        otH: 0, otM: 0, rdwH: 0, rdwM: 0, boxH: 0, boxM: 0 };

    test("another payslip's 'loaded' does not stand in for this one's: the fill fetches its own", async () => {
        setupDom(A);
        _fetchState = 'loaded';                        // the year fill's last fetch — another payslip
        _stateByNum.set(Number(A), 'checking');        // this one's own changes are not in hand
        const run = fillFromRoster(autosave);
        assert.equal(_fetchCalls, 1, "the fill took another payslip's answer as this one's and skipped its own fetch");
        _resolveFetch('loaded');
        await run;
        assert.equal(_autosaves, 1);
    });

    test("…and when its own fetch fails, it neither clears on the other payslip's answer nor says the calendar has none", async () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintText = statusLine();
        _els.bhH.value = '7';                          // a bank holiday this payslip's calendar shows nothing of
        _suggestion = () => ({ days: [] });
        _fetchState = 'loaded';
        _stateByNum.set(Number(A), 'checking');
        const run = fillFromRoster(autosave);
        _resolveFetch('base-only');                    // this payslip's own fetch: no signal
        await run;
        assert.equal(_els.bhH.value, '7', "7h of bank holiday was cleared on the strength of another payslip's recorded changes");
        assert.match(_els.rosterHintText.textContent, /couldn’t be loaded/,
            'the receipt told the member this payslip has no special-rate shifts — a fact nobody established');
    });

    test("the card neither refuses nor claims recorded changes on another payslip's answer", () => {
        card(NONE_SPECIAL);
        _fetchState = 'loaded';
        _stateByNum.set(Number(A), 'checking');
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.disabled, false,
            '"Nothing to fill this payslip" was stated on another payslip\'s answer, and the retry that would find out was locked');
        assert.doesNotMatch(_els.rosterStateBadge.textContent, /recorded changes/, "the badge vouched for this payslip's changes");
        assert.match(_els.rosterHintText.textContent, /haven’t loaded yet/);
    });

    test('a payslip whose own fetch failed is marked as the usual pattern only, though another payslip loaded', () => {
        card({ ...NONE_SPECIAL, otH: 5, otCount: 1 });
        _fetchState = 'loaded';
        _stateByNum.set(Number(A), 'base-only');
        updateRosterHint();
        assert.match(_els.rosterStateBadge.textContent, /Usual pattern only/, "this payslip's own failure went unmarked");
    });

    test("a payslip with no calendar answer of its own shows no card, though another payslip's map said none", () => {
        card(null);
        _els.bhH.value = '7';                          // what a Replace on a "none" answer would clear
        _fetchState = 'loaded';
        _stateByNum.set(Number(A), 'checking');
        updateRosterHint();
        assert.equal(_els.rosterHintBar.style.display, 'none',
            "another payslip's answer was drawn as this one's \"none\", offering to clear its 7h of bank holiday");
    });
});

// THE BACKGROUND REFRESH A PERIOD CHANGE STARTS (periods audit B1 and G7, 16 Dec 2026)
// `refreshFromCalendarInBackground` had no unit test at all: not its switched-payslip guard, the
// in-flight-edit and corrupt-blob guards, nor the clear. And the clear was incomplete: it asked the
// engine raw, so when the calendar's COMPLETE answer was "no special-rate day at all" (null), a stale gold
// figure — an RDW deleted in Admin after the payslip was filled — stayed on screen and in the £, while the
// card hid itself (RDW is not one Replace may clear) and nothing said the calendar now disagreed.
describe('the background refresh a period change starts', () => {
    const P58 = /** @type {any} */ (getPeriods().find((/** @type {any} */ x) => x.num === 58));
    /** A payslip on screen holding a gold 8h RDW restored from the snapshot. */
    function staleGoldRdw() {
        setupDom('58');
        for (const id of HM_IDS) _els[id] = input();
        _els.rdwH.value = '8'; giveRow('rdw', 'calendar');
    }
    /** @type {number} */ let _calcs = 0;
    const coord = ({ corrupt = false } = {}) => ({ calculate: () => { _calcs++; }, loadWasCorrupt: () => corrupt });
    beforeEach(() => { _calcs = 0; });

    test('the calendar\'s complete "none" takes a stale gold figure off the screen, and the £ is recalculated', async () => {
        staleGoldRdw();
        _suggestion = () => null;                  // the engine's "no special-rate day" on this payslip
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.rdwH.value, '', 'a stale gold 8h RDW survived the calendar\'s complete answer "none", and was priced');
        assert.equal(_els.rdwH.classList.contains('roster-suggested'), false);
        assert.equal(_calcs, 1, 'the take-home was not recalculated without it');
        assert.deepEqual([..._store.keys()], [], 'the refresh is display-only: it wrote nothing (invariant 11)');
    });

    test('…but never on the usual pattern alone, where the missing record may be exactly these hours', async () => {
        staleGoldRdw();
        _suggestion = () => null;
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        _resolveFetch('base-only');
        await run;
        assert.equal(_els.rdwH.value, '8');
        // …nor where the usual pattern does have another special day, so the answer is not null.
        staleGoldRdw();
        _suggestion = () => ({ satH: 8, satM: 0, satCount: 1, days: [], rdwH: 0, rdwM: 0 });
        const again = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        _resolveFetch('base-only');
        await again;
        assert.equal(_els.rdwH.value, '8', 'cleared on the usual pattern, which cannot know about a recorded RDW');
        assert.equal(_els.satH.value, '8', 'premise: the pattern\'s Saturday filled');
    });

    // AN ANSWER THAT IS NOT COMPLETE REPLACES NOTHING (Pay review, 22 Dec 2026). A payslip filled from complete data
    // (one Saturday: the other was annual leave) and reopened with no signal took the usual pattern's 16h over its
    // saved 8h, gold, and the next keystroke anywhere on the payslip saved it. loadPeriodData's order, then the fetch.
    for (const answer of ['cached', 'base-only']) {
        test(`a "${answer}" answer fills blank rows only: a figure restored from the saved payslip stays`, async () => {
            setupDom('58');
            for (const id of HM_IDS) _els[id] = input();
            _els.peerVal = { textContent: '' }; _els.slSkipCheck = { checked: false }; _els.otherAdj = { value: '' };
            _store.set(snapKey(58), JSON.stringify({ satH: 8, satM: 0 }));
            writeFormData({ satH: 8, satM: 0 }); readOwners(58);
            _suggestion = () => ({ satH: 16, satM: 0, sunH: 8, sunM: 55, days: [] });   // the usual pattern alone
            const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
            _resolveFetch(answer);
            await run;
            assert.equal(_els.satH.value, '8', 'the usual pattern replaced a saved calendar figure, for the next keystroke to save');
            assert.deepEqual([_els.sunH.value, _els.sunM.value], ['8', '55'], 'premise: a blank row is still filled');
        });
    }

    test('…and never a figure the member typed', async () => {
        staleGoldRdw();
        giveRow('rdw', 'member');
        _suggestion = () => null;
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.rdwH.value, '8', 'typed RDW was destroyed by a look');
    });

    test('a calendar figure fills a blank box, gold, and nothing is saved', async () => {
        setupDom('58');
        for (const id of HM_IDS) _els[id] = input();
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.otH.value, '5', 'premise: the mock calendar\'s 5h overtime');
        assert.equal(_els.otH.classList.contains('roster-suggested'), true);
        assert.equal(_calcs, 1);
        assert.deepEqual([..._store.keys()], []);
    });

    test('the member moved to another payslip while the fetch was out: nothing of the old one lands', async () => {
        setupDom('58');
        for (const id of HM_IDS) _els[id] = input();
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        _els.periodSelect.value = '59';
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.otH.value, '', "payslip 58's calendar was written into 59's form");
        assert.equal(_calcs, 0);
    });

    test('a fetch the fetch module cancelled writes nothing', async () => {
        setupDom('58');
        for (const id of HM_IDS) _els[id] = input();
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        _resolveFetch('cancelled');
        await run;
        assert.equal(_els.otH.value, '');
        assert.equal(_calcs, 0);
    });

    // One yes/no for the whole payslip stopped the calendar for EVERY row, under "Includes recorded changes": 1h of
    // overtime typed on a slow signal was worth £597.61 less than the same hour typed a second later (audit, 26 Dec 2026).
    test('a row typed in or emptied while the fetch was out is left as it is — and every other row is filled', async () => {
        staleGoldRdw();
        _els.otH.value = '';                       // emptied meanwhile
        _suggestion = () => ({ satH: 16, satM: 0, otH: 5, otM: 0, rdwH: 0, rdwM: 0, days: [] });
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord());
        for (const cat of ['rdw', 'ot']) giveRow(cat, 'member');   // read as the answer lands, not as it was asked for
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.rdwH.value, '8', 'a figure the member was working on was changed under them');
        assert.equal(_els.otH.value, '', 'an emptied row was filled again');
        assert.equal(_els.satH.value, '16', 'the calendar’s Saturday never arrived');
        assert.equal(_calcs, 1);
    });

    test('a payslip whose saved blob was unreadable is never written over', async () => {
        setupDom('58');
        for (const id of HM_IDS) _els[id] = input();
        const run = refreshFromCalendarInBackground(P58, 'G. Miller', coord({ corrupt: true }));
        _resolveFetch('loaded');
        await run;
        assert.equal(_els.otH.value, '', 'a corrupt payslip was overwritten by the calendar');
        assert.equal(_calcs, 0);
    });
});

// THE CALENDAR'S "NONE" ON A SINGLE FILL, AND THE BUTTON THAT CLEARS (periods audit G3, G6)
describe('a payslip whose calendar now has nothing special', () => {
    beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); });
    afterEach(() => { mock.timers.reset(); });

    test('Replace clears a stale 7h of bank holiday when the engine answers null on complete data', async () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintText = statusLine();
        _els.bhH.value = '7';                      // a bank holiday since taken off the roster
        _suggestion = () => null;
        _fetchState = 'loaded'; _stateByNum.set(Number(A), 'loaded');
        await fillFromRoster(autosave);
        assert.equal(_els.bhH.value, '', 'the stale 7h stayed: null was read as "nothing to do"');
        assert.match(_els.rosterHintText.textContent, /Cleared Bank Holiday.*your calendar shows none/);
    });

    // THE OWNER'S DECISION ("stay as is", 22 Dec 2026; docs/DECISIONS.md → "Fill from calendar": five behaviours that
    // stay). Ask Gareth before a Replace leaves either one behind: it can be read as the app wiping typed hours.
    test('the owner’s decision: Replace on complete data clears typed Boxing Day hours, and a Sunday the calendar does not hold', async () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.rosterHintText = statusLine();
        _els.boxH.value = '8'; _els.boxM.value = '15';   // typed by the member, so never gold
        _els.sunH.value = '6';
        _suggestion = () => ({ satH: 7, satM: 30, satCount: 1 });
        _fetchState = 'loaded'; _stateByNum.set(Number(A), 'loaded');
        await fillFromRoster(autosave);
        assert.deepEqual([_els.satH.value, _els.satM.value], ['7', '30'], 'premise: the Replace ran');
        assert.deepEqual([_els.boxH.value, _els.boxM.value], ['', ''], 'the typed Boxing Day hours stayed');
        assert.equal(_els.sunH.value, '', 'the Sunday the calendar does not hold stayed');
        assert.match(_els.rosterHintText.textContent, /cleared Sunday Working \+ Boxing Day Working/, 'and it says which it cleared');
    });

    // THE INCIDENT CLEARABLE_CATS RECORDS (paycalc-roster-hint.js): a Replace once destroyed 3h45m of overtime
    // a member had typed from their own notes. Overtime, Rest Day Working and bank holiday overtime exist
    // only where a change was recorded, so "none" from the calendar is "nothing on record", never "you
    // worked none". Nothing tested it: with the three added to the set, this file stayed green.
    test('Replace on complete data never clears typed overtime, Rest Day Working or bank holiday overtime', async () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        _els.otH.value = '3'; _els.otM.value = '45';
        _els.rdwH.value = '8';
        _els.bhOtH.value = '2';
        _els.satH.value = '9';                     // CONTROL: a Saturday is the roster's to answer for
        _suggestion = () => ({ sunH: 8, sunM: 0, sunCount: 1 });   // complete data: one Sunday, nothing else
        _fetchState = 'loaded'; _stateByNum.set(Number(A), 'loaded');
        await fillFromRoster(autosave);
        assert.deepEqual([_els.otH.value, _els.otM.value, _els.rdwH.value, _els.bhOtH.value], ['3', '45', '8', '2'],
            'hours the member typed, which the calendar has no record of, were cleared');
        assert.equal(_els.sunH.value, '8', 'premise: the Replace ran');
        assert.equal(_els.satH.value, '', 'CONTROL: a Saturday the roster does not give IS cleared');
    });

    // 1 Jan 2027: the last hours cleared off a payslip saved it as all noughts, "Not entered yet", and its whole pay left "This tax year so far".
    test('a Replace that leaves no hours ticks "No special-rate hours", on the calendar\'s complete "none" and then only', async () => {
        const after = async (/** @type {{ typed?: Record<string, string>, calendar?: any, saved?: any, state?: string }} */ { typed = {}, calendar = null, saved = null, state = 'loaded' }) => {
            setupDom(A);
            for (const id of HM_IDS) _els[id] = input();
            Object.assign(_els, { rosterHintText: statusLine(), noSpecialCheck: { checked: false } });
            for (const [id, v] of Object.entries(typed)) _els[id].value = v;
            _store.delete(periodKey(Number(A))); if (saved) { _store.set(periodKey(Number(A)), JSON.stringify(saved)); giveRow('rdw', 'member'); }   // emptied by hand, and the save refused
            _suggestion = () => calendar;
            _fetchState = state; _stateByNum.set(Number(A), state);
            await fillFromRoster(autosave);
            _store.delete(periodKey(Number(A)));
            return { ticked: _els.noSpecialCheck.checked, said: _els.rosterHintText.textContent };
        };
        const bh = await after({ typed: { bhH: '7' } });
        assert.match(bh.said, /Cleared Bank Holiday Rostered/, 'premise: the stale bank holiday went');
        assert.equal(bh.ticked, true);
        const gone = await after({ saved: { rdwH: 8 } });
        assert.match(gone.said, /Cleared Rest Day Working — your calendar shows none/, 'emptied on screen already: the save is what takes it off');
        assert.equal(gone.ticked, true);
        assert.equal(isTouched('rdw'), false, 'a Replace hands its rows back: a shift put on the calendar since is shown');
        assert.equal((await after({ typed: { bhH: '7', otH: '3' } })).ticked, false, 'typed overtime stays, so there are hours');
        assert.equal((await after({ typed: { bhH: '7' }, calendar: { satH: 7, satM: 30, satCount: 1 } })).ticked, false, 'the calendar has hours');
        assert.equal((await after({})).ticked, false, 'nothing was cleared: the member has not been answered for');
    });

    // "clearZeros only when the calendar data is COMPLETE" (fillFromRoster). The base-only test above gives
    // every row on screen a figure in the answer, so it cannot see a clear. Here the usual pattern has no
    // answer for two rows the calendar filled on an earlier look — the missing record may be exactly those hours.
    test('a fill from the usual pattern alone clears nothing — not even a suggested figure nobody saved', async () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        for (const cat of ['rdw', 'bh']) { _els[`${cat}H`].value = '8'; giveRow(cat, 'calendar'); }
        _suggestion = () => ({ satH: 7, satM: 30, satCount: 1, days: [] });
        const run = fillFromRoster(autosave);
        _resolveFetch('base-only');
        await run;
        assert.deepEqual([_els.satH.value, _els.satM.value], ['7', '30'], 'premise: the usual pattern\'s Saturday was filled');
        assert.deepEqual([_els.rdwH.value, _els.bhH.value], ['8', '8'],
            'figures were cleared on an answer that cannot know what was recorded');
    });

    test('the card is drawn for that stale figure, with a live Replace button', () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' },
            rosterStateBadge: statusLine(), rosterHintText: { textContent: '' } });
        _els.bhH.value = '7';
        _suggestion = () => null;
        _stateByNum.set(Number(A), 'loaded');
        updateRosterHint();
        assert.notEqual(_els.rosterHintBar.style.display, 'none', 'the card hid the only way to clear the stale 7h');
        assert.equal(_els.fillFromRosterBtn.disabled, false, '"Nothing to fill this payslip" locked the button that clears it');
        assert.equal(_els.fillFromRosterBtn.textContent, 'Replace with calendar values');
    });

    // 1 Jan 2027: a rest day worked, filled, saved, then deleted in Admin. Its box is emptied on screen, and storage keeps it.
    test('hours saved here that the calendar no longer has keep the card and a live Replace, whatever else the calendar says', () => {
        for (const calendar of [null, { days: [], satH: 7, satM: 30, satCount: 1 }]) {
            setupDom(A);
            for (const id of HM_IDS) _els[id] = input();
            Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' }, rosterStateBadge: statusLine(), rosterHintText: { textContent: '' } });
            if (calendar) { _els.satH.value = '7'; _els.satM.value = '30'; }
            _suggestion = () => calendar;
            _stateByNum.set(Number(A), 'loaded');
            const look = (/** @type {any} */ data) => {
                _store.set(periodKey(Number(A)), JSON.stringify(data)); updateRosterHint(); _store.delete(periodKey(Number(A)));
                return { card: _els.rosterHintBar.style.display !== 'none', button: !_els.fillFromRosterBtn.hidden && !_els.fillFromRosterBtn.disabled, says: _els.fillFromRosterBtn.textContent };
            };
            const kept = calendar ? { satH: 7, satM: 30 } : {};
            const quiet = look(kept);
            assert.equal(quiet.card && quiet.button, false, 'premise: with nothing gone there is no act here');
            assert.deepEqual(look({ ...kept, rdwH: 8 }), { card: true, button: true, says: 'Replace with calendar values' });
        }
    });

    test('a typed 0 the calendar agrees with is nothing to clear: no card, and no button left up over matching rows', () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' },
            rosterStateBadge: statusLine(), rosterHintText: { textContent: '' } });
        _els.sunH.value = '0';
        _suggestion = () => null;
        _stateByNum.set(Number(A), 'loaded');
        updateRosterHint();
        assert.equal(_els.rosterHintBar.style.display, 'none', 'a button to clear a 0 the calendar has too');
        _suggestion = () => ({ days: [], satH: 8, satM: 0, satCount: 1 });
        _els.satH.value = '8'; _store.set(periodKey(Number(A)), JSON.stringify({ satH: 8, satM: 0, sunNone: true }));
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.hidden, true);
        _els.sunH.value = '5';
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.hidden, false, 'CONTROL: 5h the calendar has not is something to clear');
    });

    test('CONTROL: with nothing a Replace could clear, the calendar\'s "none" draws no card at all', () => {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' },
            rosterStateBadge: statusLine(), rosterHintText: { textContent: '' } });
        _els.otH.value = '3';                      // typed overtime: not a figure Replace may clear
        _suggestion = () => null;
        _stateByNum.set(Number(A), 'loaded');
        updateRosterHint();
        assert.equal(_els.rosterHintBar.style.display, 'none', 'an empty card, with a button that has nothing to do');
    });
});

// "REPLACE" ASKS WHAT IS THE MEMBER'S, NOT WHAT IS IN THE BOXES (D1, the Pay plan of 19 Dec 2026)
// The background refresh puts the calendar's figures into the boxes in gold, display-only. The button read
// "Replace with calendar values" over them on a payslip with nothing saved, against the page's own help
// ("Once you've typed values, the same button reads Replace…").
describe('the Fill button names what a tap would do to the member\'s own figures', () => {
    /** The card for payslip A, over a calendar answer of 16h 50m on Saturdays. */
    function card() {
        setupDom(A);
        for (const id of HM_IDS) _els[id] = input();
        Object.assign(_els, { rosterHintBar: { style: {} }, rosterRows: { innerHTML: '' },
            rosterStateBadge: statusLine(), rosterHintText: { textContent: '' } });
        _suggestion = () => ({ days: [], satH: 16, satM: 50 });
        _stateByNum.set(Number(A), 'loaded');
    }
    /** The calendar's figure shown in gold, as the background refresh leaves it. */
    function gold() {
        _els.satH.value = '16'; giveRow('sat', 'calendar');
        _els.satM.value = '50'; giveRow('sat', 'calendar');
    }

    test('gold suggestions on a payslip with nothing saved read "Fill from calendar"', () => {
        card(); gold();
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.textContent, 'Fill from calendar',
            'the gold suggestions were counted as the member\'s own entries');
    });

    test('the same gold figures, once saved (a Fill keeps the gold mark), read "Replace with calendar values"', () => {
        card(); gold();
        _store.set(periodKey(Number(A)), JSON.stringify({ satH: 16, satM: 50 }));
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.textContent, 'Replace with calendar values');
    });

    // One loud act a card, and only while it has something to do (design review, 24 Dec 2026).
    test('the button is gone once every row carries its ✓ (a tap would change nothing), and back while one differs or is not saved', () => {
        const quiet = () => _els.fillFromRosterBtn.hidden === true;
        card(); gold();
        _suggestion = () => ({ days: [], satH: 16, satM: 50, satCount: 2 });
        updateRosterHint();
        assert.equal(quiet(), false, 'figures suggested and not saved: filling them is still the act');
        _store.set(periodKey(Number(A)), JSON.stringify({ satH: 16, satM: 50 }));
        updateRosterHint();
        assert.equal(quiet(), true, 'everything matches, and a button that does nothing is still offered');
        _els.satH.value = '12';
        updateRosterHint();
        assert.equal(quiet(), false, 'a figure that differs has something to replace');
    });

    test('a typed figure reads "Replace with calendar values"', () => {
        card();
        _els.satH.value = '12';
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.textContent, 'Replace with calendar values');
    });

    test('a saved period that cannot be read counts as entered: "Replace with calendar values"', () => {
        card(); gold();
        _store.set(periodKey(Number(A)), '{not json');
        updateRosterHint();
        assert.equal(_els.fillFromRosterBtn.textContent, 'Replace with calendar values',
            'a payslip whose saved figures could not be read was offered a plain Fill over them');
    });
});

// THE RECEIPT PUTS BACK ONLY ITS OWN TEXT (periods audit G4; review, 21 Nov 2026)
describe('the fill receipt, eight seconds on', () => {
    beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); });
    afterEach(() => { mock.timers.reset(); });

    test('the hint the receipt replaced comes back', async () => {
        setupDom(A);
        _els.rosterHintText = statusLine();
        _els.rosterHintText.textContent = 'the hint before';
        _fetchState = 'loaded';
        await fillFromRoster(autosave);
        assert.match(_els.rosterHintText.textContent, /Filled/);
        mock.timers.tick(4000);
        assert.match(_els.rosterHintText.textContent, /Filled/, 'four seconds is too short to read a £ before and after');
        mock.timers.tick(4000);
        assert.equal(_els.rosterHintText.textContent, 'the hint before');
    });

    test('…but never over the hint of the payslip the member moved to in those seconds', async () => {
        setupDom(A);
        _els.rosterHintText = statusLine();
        _els.rosterHintText.textContent = 'the hint before';
        _fetchState = 'loaded';
        await fillFromRoster(autosave);
        _els.rosterHintText.textContent = 'the next payslip’s hint';
        mock.timers.tick(8000);
        assert.equal(_els.rosterHintText.textContent, 'the next payslip’s hint',
            'the old payslip\'s hint landed over the one on screen');
    });
});

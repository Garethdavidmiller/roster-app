// @ts-check
// @lane unit
/**
 * paycalc-year-card.test.mjs — THE "THIS TAX YEAR SO FAR" BLOCK AND ITS BULK-FILL CONTROL.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-year-card.test.mjs
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────────────────────────
 *
 * `module-coverage-parity.test.mjs` recorded exactly one module as a GENUINE gap rather than a boot
 * shim or something driven through its DOM by e2e: this one. It was put there deliberately, with the
 * external reviewer's own ordering attached — test it eventually, but nowhere near above the Admin
 * range writer — so the debt would be visible on every run instead of being rediscovered. This pays
 * it, and `UNNAMED_BY_DESIGN` is now boot shims and behaviour-driven modules only.
 *
 * The module's own header says what it is: "the RULES all live in paycalc-fill-year.js (pure,
 * tested); this module renders and sequences." That division is exactly why the gap mattered. The
 * rules have 40-odd cases next door. What nothing exercised is the render that decides whether the
 * fix-the-emptiness control is on screen at all, and the six-step sequence that runs after the fill
 * returns — and a sequencer's failures are invisible to a rules suite by construction.
 *
 * ── ORGANISED BY WHAT A WRONG ANSWER COSTS ──────────────────────────────────────────────────────
 *
 *   A. THE CONTROL THAT FIXES THE EMPTINESS DISAPPEARS. The from-zero state is the whole reason the
 *      v22.06 extraction happened: the block used to hide entirely until one payslip had hours,
 *      which hid the bulk-fill button from exactly the member it helps most — a new starter, or
 *      anybody who has never entered a payslip. Regressing it is silent, because the block is
 *      SUPPOSED to hide sometimes, so the broken state looks like the correct one.
 *   B. A CONTROL THAT NEVER COMES BACK. The button disables and relabels itself, and the thing that
 *      restores it is a re-render that only happens on the way out through success. This is the same
 *      defect class as `admin-saved-changes` and the range-booking `finally`, and it was REAL here:
 *      see the block's own note. A member whose fill fails is left with a dead button reading
 *      "Filling from your calendar…" and no message at all.
 *   C. A RECEIPT THAT SPEAKS FOR THE WRONG YEAR. The receipt is module state that outlives the
 *      render. It is tied to `ty.label` precisely so that switching tax years does not leave "Filled
 *      5 payslips" standing under a year in which nothing was filled — a false statement about the
 *      member's own pay data, in the app's voice.
 *   D. THE POST-FILL ORDER. Three steps whose ORDER is load-bearing and whose effects are otherwise
 *      identical. The year card's reset after the loop forgets every payslip's recorded changes, so
 *      the on-screen period's must be fetched again BEFORE anything repaints from them.
 *      Get it wrong and the hint bar describes a different period's shifts, confidently.
 *
 * ── THE HARNESS ────────────────────────────────────────────────────────────────────────────────
 *
 * Three mocks, each for a reason, and everything else is the real module:
 *
 *   · `session.js` and `paycalc-roster-suggestions.js` reach `firebase-client.js`, which imports the
 *     SDK from gstatic over https and cannot load in Node. That is the only reason either is mocked.
 *     `getSession` returns a name and nothing else, so `getLoggedMember` does its REAL lookup
 *     against the REAL roster — a fixture member would let that lookup start failing unnoticed.
 *   · `paycalc-roster-hint.js` is mocked ONLY to observe `updateRosterHint` for section D's ordering;
 *     its `snapKey` is the real one, reached past the mock via `?real`, because that key is what the
 *     gold provenance snapshot is written under.
 *
 * `computeYearSoFar`, `getPeriods`, `periodsInTaxYear`, `readSavedPeriod`, `periodKey`, the whole of
 * `paycalc-fill-year.js` and `lsSetBothVerified` are all REAL, over an in-memory `localStorage`. So
 * the counts, the missing list and the writes are the app's own answers, not restated ones.
 *
 * THE YEAR IS 2025/26 ON PURPOSE. All thirteen of its paydays are in the past and always will be, so
 * "13 paid payslips" is a fact rather than a reading taken on the afternoon the test was written.
 * `renderYearCard` does not pass a `now` to `computeYearSoFar`, so a current-year fixture would have
 * counted a different number of paid periods every four weeks.
 *
 * ── WHAT THIS SUITE DELIBERATELY DOES NOT COVER, AND WHY ────────────────────────────────────────
 *
 * THE HPP LUMP JOINING THESE TOTALS needs a paid January payslip, so section G pins the clock to
 * February 2027. A year's premium is paid the January AFTER it ends, so the 2026/27 block must read
 * the 2025/26 flags (the v18.84 fix); against today's clock its January payslip (15 Jan 2027) is not
 * yet paid, and the right year and the wrong one looked the same from here. The relation itself is
 * owned by `paycalc-hpp-schedule.test.mjs` and its arrival in the totals by
 * `paycalc-year-summary.test.mjs`; section G is the render reading the right year's flags.
 *
 * ── TEETH ──────────────────────────────────────────────────────────────────────────────────────
 *
 * Mutation-verified; each mutation and what caught it is recorded beside the case it belongs to.
 * Every anchor was confirmed to APPLY before its result was believed — an anchor that matches
 * nothing reports as a survivor and is not one.
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';

// ── IN-MEMORY localStorage ──────────────────────────────────────────────────────────────────────
// The real `ls.js`, `paycalc-migrations.js` and `computeYearSoFar` all run against this, so a saved
// payslip in a test is stored and read back through the app's own namespacing.
const _store = new Map();
/** Keys whose READ throws, as a refusing storage does — one case refuses the premium's tick. */
const _refuseRead = new Set();
global.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => {
        if (_refuseRead.has(k)) throw new Error('SecurityError (test)');
        return _store.has(k) ? _store.get(k) : null;
    },
    setItem: (/** @type {string} */ k, /** @type {any} */ v) => _store.set(k, String(v)),
    removeItem: (/** @type {string} */ k) => _store.delete(k),
    key: (/** @type {number} */ i) => [...
        _store.keys()][i] ?? null,
    get length() { return _store.size; },
});

// ── THE FAKE DOM ────────────────────────────────────────────────────────────────────────────────
// Only three ids are reached for: the block itself, the tax-code field the render reads, and the
// period select `currentPeriodNum()` asks for the ON-SCREEN period.

/** @type {any} */ let _block;
/** @type {string} */ let _periodSelectValue = '37';

function makeBlock() {
    let html = '';
    return {
        id: 'ytdYearSoFar', hidden: false,
        /** Writes are COUNTED. `_runFill` restores the control by having the block RE-RENDERED, not
         *  by un-disabling the button it holds — so "the control came back" is the claim that a
         *  render happened after the click, and nothing else can stand in for it. Asserting on the
         *  button object cannot: after a re-render that object is detached and still disabled, in
         *  the fixed code as much as the broken. */
        renders: 0,
        get innerHTML() { return html; },
        set innerHTML(v) { html = String(v ?? ''); this.renders++; },
        /** @type {Record<string, Function[]>} */ _on: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (this._on[t] ??= []).push(fn); },
    };
}
global.document = /** @type {any} */ ({
    getElementById: (/** @type {string} */ id) => (
        id === 'ytdYearSoFar' ? _block
            : id === 'taxCode' ? { value: '1257L' }
                : id === 'periodSelect' ? { value: _periodSelectValue }
                    : null),
});

// ── THE MOCKS ───────────────────────────────────────────────────────────────────────────────────

/** Ordered log of the sequenced side effects, for section D. */
/** @type {string[]} */ let _events = [];
/** What `getRosterSuggestion` answers this time. */
/** @type {(p: any) => any} */ let _suggest = () => null;
/** What `fetchOverridesForPeriod` answers this time. */
/** @type {(p: any) => Promise<string>} */ let _fetch = async () => 'loaded';

/** The signed-in identity, mutable so one case can point it at a name the roster does not hold.
 *  Only `name` is supplied — `getLoggedMember` then does its REAL lookup against the REAL roster. */
const _session = { name: 'G. Miller' };
mock.module('../session.js', {
    namedExports: { getSession: () => ({ name: _session.name }) },
});

mock.module('../paycalc-roster-suggestions.js', {
    namedExports: {
        // (Bank holidays are the real ones now — bhsForYear moved to paycalc-periods.js, Nov 2026. They
        // only move the pay ARITHMETIC, which is paycalc-year-summary's subject, not this file's —
        // every count and list asserted below is independent of them.)
        getOverridesFetchState: () => 'loaded',
        // Recorded, so section D can see the stale-fetch invalidation happen before the restore.
        resetOverrides: () => { _events.push('reset'); },
        getRosterSuggestion: (/** @type {any} */ p) => _suggest(p),
        fetchOverridesForPeriod: async (/** @type {any} */ p) => {
            _events.push(`fetch:${p.num}`);
            return _fetch(p);
        },
    },
});

const _realHint = await import('../paycalc-roster-hint.js?real');
mock.module('../paycalc-roster-hint.js', {
    namedExports: {
        snapKey: _realHint.snapKey,               // real — it names where the gold snapshot lands
        updateRosterHint: () => { _events.push('hint'); },
    },
});

const { CONFIG, getPeriods } = await import('../paycalc-periods.js');
const { periodsInTaxYear } = await import('../paycalc-hpp-schedule.js');
const { periodKey, hppEstKey, hppIncKey } = await import('../paycalc-migrations.js');
const { emptyPeriodData } = await import('../paycalc-form-data.js');
const { initYearCard, renderYearCard } = await import('../paycalc-year-card.js');
const { setUnread } = await import('../paycalc-store.js');

/** The completed tax year — see the harness note. */
const TY = /** @type {any} */ (CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
assert.ok(TY, 'the 2025/26 tax year must exist — this suite is built on its paydays being past');
/** Its thirteen periods, in order, from the real period calendar. */
const TY_PERIODS = periodsInTaxYear(TY, getPeriods());
assert.equal(TY_PERIODS.length, 13, 'a four-weekly year is 13 periods');
assert.ok(TY_PERIODS.every((/** @type {any} */ p) => p.payday <= new Date()),
    'every 2025/26 payday must be in the past, or the paid count here is a moving target');

/** Render args a case can vary one field of. */
const ARGS = { ty: TY, plan: 'plan2', pgLoan: false, slPaidOffFromP: 0, bpLump: null };
const render = (/** @type {any} */ over = {}) => renderYearCard({ ...ARGS, ...over });

/** Mark a period as ENTERED by saving real period data with hours in it. */
function enter(/** @type {number} */ pNum) {
    const d = /** @type {any} */ (emptyPeriodData());
    d.otH = 5;
    localStorage.setItem(periodKey(pNum), JSON.stringify(d));
}

/** A clickable stand-in for the button the render just described. `closest` resolves to ITSELF,
 *  which is how the module's delegated listener finds it. */
function fillButton() {
    assert.match(_block.innerHTML, /id="fillYearBtn"/, 'the case needs the fill button on screen');
    /** @type {any} */ const btn = { id: 'fillYearBtn', disabled: false, textContent: 'Fill these from your calendar' };
    btn.closest = (/** @type {string} */ sel) => (sel === '#fillYearBtn' ? btn : null);
    return btn;
}

/** The click listener is NOT async and does not return its promise — it fires `_runFill` and
 *  returns — so one tick is not enough to see the sequence finish. Drain generously. */
async function settle() {
    for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
}

/** Fire the REAL delegated listener the factory attached, with `btn` as the event target. */
async function clickFill(/** @type {any} */ btn) {
    const handler = _block._on.click?.[0];
    assert.ok(handler, 'initYearCard must have attached a click listener');
    handler({ target: btn });
    await settle();
}

/** Everything the coordinator hook was handed. */
/** @type {any[]} */ let _afterFillReceipts = [];

beforeEach(() => {
    _store.clear();
    _events = [];
    _afterFillReceipts = [];
    _suggest = () => null;
    _fetch = async () => 'loaded';
    _session.name = 'G. Miller';
    _periodSelectValue = String(TY_PERIODS[0].num);
    _block = makeBlock();
    initYearCard({
        afterFill: (/** @type {any} */ r) => {
            _events.push('afterFill');
            _afterFillReceipts.push(r);
            render();                   // the coordinator recalculates, which re-renders this block
        },
    });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// A. THE CONTROL THAT FIXES THE EMPTINESS DISAPPEARS
// ════════════════════════════════════════════════════════════════════════════════════════════════

describe('the control that fixes the emptiness', () => {
    test('a member with NOTHING entered still gets the block, the count and the button', () => {
        // The v22.06 defect, and the reason this module exists. Before it, `!y.entered` returned
        // early and hid the block — so the one member the bulk fill was built for could not see it.
        render();
        assert.equal(_block.hidden, false, 'the block must not hide from a member with nothing entered');
        assert.match(_block.innerHTML, /0 of 13 paid payslips entered/);
        assert.match(_block.innerHTML, /id="fillYearBtn"/, 'the bulk-fill button is the point');
        assert.match(_block.innerHTML, /Not entered yet:/);
        // MUTATION: restoring the early return (`if (!y.entered) { el.hidden = true; return; }`)
        // fails here and nowhere else in the estate.
    });

    test('the from-zero variant shows NO totals rows — there is nothing to total', () => {
        // Not decoration. A row reading "Taxable pay ≈ £0.00" over a year nobody has entered is a
        // figure about somebody's pay, and it is not zero, it is unknown.
        render();
        assert.doesNotMatch(_block.innerHTML, /yearso-row/, 'no totals rows with nothing entered');
        assert.doesNotMatch(_block.innerHTML, /If the rest of/, 'and no projection from no data');
    });

    test('once a payslip is entered the totals and the projection appear', () => {
        enter(TY_PERIODS[0].num);
        render();
        assert.match(_block.innerHTML, /1 of 13 paid payslips entered/);
        assert.match(_block.innerHTML, /Taxable Pay/);
        assert.match(_block.innerHTML, /National Insurance/);
        assert.match(_block.innerHTML, /If the rest of 2025\/26 looks similar/);
        assert.match(_block.innerHTML, /rough/, 'the projection must stay labelled rough');
    });

    test('every paid payslip entered: no button, and no projection — there is no "rest" of the year (paycalc-2-20)', () => {
        // The honest end state: no missing list and no button. And a finished year read "Take-home ≈ £X" and then
        // "If the rest of 2025/26 looks similar: take-home ≈ £X for the year" — the same figure, under a heading about
        // what is left.
        for (const p of TY_PERIODS) enter(p.num);
        render();
        assert.match(_block.innerHTML, /13 of 13 paid payslips entered/);
        assert.doesNotMatch(_block.innerHTML, /id="fillYearBtn"/, 'nothing missing, so no fill button');
        assert.match(_block.innerHTML, /Take-home/);
        assert.doesNotMatch(_block.innerHTML, /If the rest of/);
    });

    test('with nothing entered AND nothing missing, the block hides entirely', () => {
        // The legitimate hidden state, and the reason case 1 above has to exist: hiding is correct
        // HERE, so a regression that hides the from-zero member too looks like this and is not.
        // A tax year whose periods are not on the calendar yet has nothing paid and nothing to name
        // — which is what a future year looks like before the period calendar is extended to it.
        const notOnTheCalendarYet = { ...TY, label: '2099/00', first: 400, last: 412 };
        assert.equal(periodsInTaxYear(notOnTheCalendarYet, getPeriods()).length, 0,
            'precondition: this year genuinely has no periods');
        render({ ty: notOnTheCalendarYet });
        assert.equal(_block.hidden, true, 'nothing to say means hidden');
        assert.equal(_block.innerHTML, '', 'and the previous year’s block is cleared, not left up');
    });

    test('only UNREADABLE payslips: no £0.00 totals, no projection — a warning (paycalc-2-20)', () => {
        // Four "≈ £0.00" rows and a £0.00 projection were figures about pay nobody could read.
        localStorage.setItem(periodKey(TY_PERIODS[0].num), '{corrupt');
        render();
        assert.equal(_block.hidden, false);
        assert.doesNotMatch(_block.innerHTML, /yearso-row/);
        assert.doesNotMatch(_block.innerHTML, /If the rest of/);
        assert.match(_block.innerHTML, /Couldn’t read 1 saved payslip, so there is nothing to total yet/);
        // …and with EVERY payslip unreadable, nothing is missing — the block must still say so.
        for (const p of TY_PERIODS) localStorage.setItem(periodKey(p.num), '{corrupt');
        render();
        assert.equal(_block.hidden, false, 'a year of unreadable payslips hid the block that says so');
        assert.match(_block.innerHTML, /Couldn’t read 13 saved payslips/);
    });

    // …and beside totals that DO exist, the same payslip is said too (test audit, 22 Dec 2026): the totals leave
    // its pay out, and the line that says so could be deleted with every pay suite green.
    test('one payslip unreadable beside others entered: the totals are shown, and said to be too low', () => {
        enter(TY_PERIODS[0].num);
        localStorage.setItem(periodKey(TY_PERIODS[1].num), '{corrupt');
        render();
        assert.match(_block.innerHTML, /yearso-row/, 'premise: there are totals');
        assert.match(_block.innerHTML, /Couldn’t read 1 saved payslip, so these totals may be too low\./);
    });

    test('every paid payslip is NAMED, not just counted', () => {
        // v18.42: "3 of 13" is a status; the dates are what make it actionable.
        enter(TY_PERIODS[0].num);
        render();
        const list = _block.innerHTML.match(/Not entered yet: ([^<]*)/)?.[1] ?? '';
        assert.ok(list.length > 0, 'the missing payslips must be listed');
        assert.doesNotMatch(list, /undefined|NaN|Invalid/, 'the list is dates, not a broken format');
        // A date never breaks across a line (Release 9: "8 / May" at 375px): each one's space is a no-break space.
        assert.match(list, /\d\u00a0[A-Z][a-z]{2}/, 'the dates are held whole');
        assert.doesNotMatch(list, /\d [A-Z][a-z]{2}/, 'no date with a breaking space in it');
    });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// B. A CONTROL THAT NEVER COMES BACK
// ════════════════════════════════════════════════════════════════════════════════════════════════

describe('a control that never comes back', () => {
    test('a successful fill hands the coordinator a receipt and re-renders the block', async () => {
        _suggest = () => ({ otH: 3, otM: 0 });
        render();
        await clickFill(fillButton());
        assert.equal(_afterFillReceipts.length, 1, 'the coordinator hook must run');
        assert.ok(_afterFillReceipts[0].filled.length > 0, 'and be handed what was filled');
        assert.match(_block.innerHTML, /yearso-receipt/, 'the receipt must reach the screen');
        assert.match(_block.innerHTML, /Filled \d+ payslip/);
    });

    test('A FILL THAT THROWS LEAVES A LIVE BUTTON AND SAYS SO', async () => {
        // THE DEFECT THIS CASE WAS WRITTEN FOR, found by writing it and reproduced before the fix.
        // `_runFill` disables the button and relabels it, and the only thing that restores either is
        // the re-render on the way out through success. `deps.suggest` is NOT inside
        // `fillYearFromCalendar`'s try — only `fetchOverrides` is — so a roster read that throws
        // rejected out of the handler as an unhandled promise rejection: nothing on screen, and a
        // permanently disabled button reading "Filling from your calendar…". The member's only
        // escape was to change an input and force a recalculate, which nothing tells them to do.
        _suggest = () => { throw new Error('roster unreachable'); };
        render();
        const before = _block.renders;
        await clickFill(fillButton());
        assert.ok(_block.renders > before,
            'the block must be RE-RENDERED after the failure — that is the whole restore mechanism');
        assert.match(_block.innerHTML, /id="fillYearBtn"/, 'and the rebuilt block carries a live button');
        assert.match(_block.innerHTML, /yearso-receipt/, 'the member must be told it failed');
        assert.match(_block.innerHTML, /Couldn’t finish filling/);
        // MUTATION: removing the `catch` in `_runFill` fails this case. Moving the re-render out of
        // the catch and into the `finally` does NOT fail it, and that is correct — either position
        // restores the control; the catch is where the message is composed.
    });

    test('the failure message never claims nothing was written', async () => {
        // The `partialCommit` rule, in this module's language. The loop writes period by period, so
        // a throw part-way leaves earlier periods FILLED. A message saying "nothing was changed"
        // would be false exactly when it matters, and would invite a retry against half-written
        // data. The message points at the on-screen list instead, which is now accurate.
        _suggest = () => { throw new Error('roster unreachable'); };
        render();
        await clickFill(fillButton());
        // The precondition names the FAILURE receipt specifically, not merely "a receipt". `_receipt`
        // is module state with no reset hook, so a success receipt from an earlier case in this file
        // is still standing when this one runs — and a loose `assert.ok(receipt)` was satisfied by
        // it, which made this case pass against a build that had no failure message at all.
        const receipt = _block.innerHTML.match(/yearso-receipt[^>]*>([\s\S]*?)<\/div><\/div>/)?.[1];
        assert.ok(receipt, 'precondition: a receipt is on screen to read');
        assert.match(receipt, /Couldn’t finish filling/, 'precondition: it is the FAILURE receipt');
        assert.doesNotMatch(receipt, /[Nn]othing was (changed|lost|written)/,
            'a partial write must not be reported as no write');
    });

    test('a recalculation DURING a fill draws a button that says so, not a live-looking one (paycalc-2-8)', async () => {
        // Any calculate() while the fill waits on the network rebuilds this block. It used to draw a
        // fresh, enabled "Fill these from your calendar" whose taps `_filling` silently ignored.
        /** @type {Function[]} */ const held = [];
        // One stays missing: its recorded changes do not load, so the fill leaves it (rule 3). A null
        // suggestion no longer does — on a loaded answer that payslip is checked as having no
        // special-rate hours, and counts as entered.
        _fetch = (/** @type {any} */ p) => new Promise((r) => held.push(() => r(p.num === TY_PERIODS[12].num ? 'base-only' : 'loaded')));
        _suggest = () => ({ otH: 3, otM: 0 });
        render();
        clickFill(fillButton());
        await settle();
        render();                                             // what any calculate() during the fill does
        const midFill = _block.innerHTML;
        // Release everything BEFORE asserting: a held fetch left behind would keep the fill (and its
        // 15-second timers) alive past a failure here.
        for (let i = 0; i < 40 && held.length; i++) { held.splice(0).forEach((r) => r()); await settle(); }
        assert.match(midFill, /id="fillYearBtn"[^>]* disabled/, 'the button looked live mid-fill');
        assert.match(midFill, /Filling from your calendar…/);
        assert.equal(_afterFillReceipts.length, 1, 'precondition: the fill finished');
        assert.match(_block.innerHTML, /id="fillYearBtn"/, 'precondition: one payslip is still missing');
        assert.doesNotMatch(_block.innerHTML, /disabled/, 'the re-render after the fill must draw a LIVE button');
    });

    test('the re-fetch of the payslip on screen is bounded too — a silent connection cannot hold the fill (paycalc-2-14)', async () => {
        const onScreen = TY_PERIODS[0];
        for (const p of TY_PERIODS.slice(0, 12)) enter(p.num);   // only the last is fillable
        _periodSelectValue = String(onScreen.num);
        _suggest = () => ({ otH: 3, otM: 0 });
        _fetch = (/** @type {any} */ p) => (p.num === onScreen.num ? new Promise(() => {}) : Promise.resolve('loaded'));
        _block = makeBlock();
        initYearCard({
            afterFill: (/** @type {any} */ r) => { _events.push('afterFill'); _afterFillReceipts.push(r); render(); },
            fetchTimeoutMs: 30,
        });
        render();
        await clickFill(fillButton());
        // Waited FOR, never slept past (test audit, 22 Dec 2026): this was one 100 ms sleep against the 30 ms limit — a
        // guess that a loaded machine can lose. The fill ending is the condition; two seconds without it is the defect.
        for (let i = 0; i < 200 && !_afterFillReceipts.length; i++) await new Promise((r) => setTimeout(r, 10));
        assert.equal(_afterFillReceipts.length, 1, 'the fill never finished: its re-fetch of the payslip on screen had no time limit');
        assert.match(_block.innerHTML, /yearso-receipt/);
        const at = _events.indexOf(`fetch:${onScreen.num}`);
        assert.ok(at >= 0 && _events.slice(at + 1).includes('reset'),
            'no answer in time: the late one is cancelled and the hint bar says base-only');
    });

    test('a second click while a fill is in flight is ignored', async () => {
        // `_filling` guards it. Not catastrophic — rule 1 means a fill cannot overwrite — but two
        // loops interleaving leave the suggestion module\'s override map on an unpredictable period,
        // which is what section D is about.
        // EVERY pending fetch is held and then released. Holding only the first would leave the
        // fill loop suspended for ever and `_filling` stuck true — which is module state, so the
        // next test's click would be silently ignored and its failure would look like a defect in
        // the code rather than in this harness. It did, exactly once, before this comment existed.
        /** @type {Function[]} */ const held = [];
        _fetch = () => new Promise((r) => held.push(() => r('loaded')));
        _suggest = () => ({ otH: 3, otM: 0 });
        render();
        const btn = fillButton();
        clickFill(btn);                              // fires and suspends on the first fetch
        await settle();
        clickFill(btn);                              // the second, while the first is still waiting
        await settle();
        assert.deepEqual(_afterFillReceipts, [], 'precondition: the first fill has not finished');
        // Release everything the loop is waiting on, including any the second click added.
        for (let i = 0; i < 40 && held.length; i++) { held.splice(0).forEach((r) => r()); await settle(); }
        assert.equal(_afterFillReceipts.length, 1, 'exactly one fill may run, and it must finish');
    });
});

// ── WHILE THE PAGE IS UNREAD (paycalc-unread.js rule 4) ──────────────────────────────────────────
// The write gate (paycalc-store.js) refuses every fill write then, so the button is locked as
// `paintUnread` locks it — and a block REBUILT while unread (a fill's own error path) must not draw a
// live one. A fill already under way when the page goes unread says why its payslips were not saved.
describe('a fill while the page is unread', () => {
    afterEach(() => setUnread(null));

    test('a block rebuilt while unread draws the fill button locked, as paintUnread would', () => {
        setUnread('entries');
        render();
        assert.match(_block.innerHTML, /id="fillYearBtn"[^>]* disabled data-unread-lock="1"/, 'a live button while every write is refused');
        setUnread(null);
        render();
        assert.doesNotMatch(_block.innerHTML, /id="fillYearBtn"[^>]*disabled/, 'and live again once a read has worked');
    });

    test('payslips a fill could not save because the page went unread are named, with the reason', async () => {
        _suggest = () => { setUnread('entries'); return { otH: 3, otM: 0 }; };
        render();
        await clickFill(fillButton());
        assert.equal(_afterFillReceipts[0]?.filled.length, 0, 'nothing was written');
        assert.match(_block.innerHTML, /Not saved: [^<]* — the payslip on screen couldn’t be loaded, so nothing was written\. Select Try again, then fill these again\./);
        assert.doesNotMatch(_block.innerHTML, /this device refused/, 'never blamed on the device');
    });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// C. A RECEIPT THAT SPEAKS FOR THE WRONG YEAR
// ════════════════════════════════════════════════════════════════════════════════════════════════

describe('a receipt that speaks for the wrong year', () => {
    test('the receipt DISAPPEARS when the member switches tax year', async () => {
        // Module state outliving its subject. "Filled 5 payslips from your calendar" standing under
        // a year in which nothing was filled is a false statement about the member's own pay data.
        _suggest = () => ({ otH: 3, otM: 0 });
        render();
        await clickFill(fillButton());
        assert.match(_block.innerHTML, /yearso-receipt/, 'precondition: a receipt is showing');

        const other = /** @type {any} */ (CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label !== TY.label));
        render({ ty: other });
        assert.doesNotMatch(_block.innerHTML, /yearso-receipt/,
            "last year’s receipt must not stand under this year");
        // MUTATION: dropping the `_receipt.tyLabel === ty.label` test fails this case.
    });

    test('and comes back when they switch back', async () => {
        // The tie is to the LABEL, not a one-shot flag — the receipt is still true of that year.
        _suggest = () => ({ otH: 3, otM: 0 });
        render();
        await clickFill(fillButton());
        const other = /** @type {any} */ (CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label !== TY.label));
        render({ ty: other });
        render();
        assert.match(_block.innerHTML, /yearso-receipt/);
    });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// D. THE POST-FILL ORDER
// ════════════════════════════════════════════════════════════════════════════════════════════════

describe('the post-fill order', () => {
    test('the ON-SCREEN period\'s overrides are restored BEFORE anything repaints', async () => {
        // The reset after the loop forgets every payslip's recorded changes. Every repaint after that —
        // the reloaded form, the hint bar — reads them. So the last fetch before the coordinator runs
        // must be the period the member is looking at, and not whichever one the loop happened to end on.
        for (const p of TY_PERIODS.slice(0, 12)) enter(p.num);   // leave exactly one fillable
        const lastFillable = TY_PERIODS[12];
        const onScreen = TY_PERIODS[0];
        _periodSelectValue = String(onScreen.num);
        _suggest = () => ({ otH: 3, otM: 0 });
        render();
        await clickFill(fillButton());

        const fetches = _events.filter((e) => e.startsWith('fetch:'));
        assert.deepEqual(fetches, [`fetch:${lastFillable.num}`, `fetch:${onScreen.num}`],
            'the loop fetches the fillable period, then the on-screen one is put back');
        const tail = _events.slice(_events.indexOf(`fetch:${onScreen.num}`));
        assert.deepEqual(tail, [`fetch:${onScreen.num}`, 'afterFill', 'hint'],
            'restore, then repaint, then the hint bar');
        // A fetch the loop abandoned on its timeout could resolve AFTER the restore and put a
        // different period's changes back — so the token is bumped (the reset) before restoring.
        assert.equal(_events[_events.indexOf(`fetch:${onScreen.num}`) - 1], 'reset',
            'outstanding fetches must be invalidated immediately before the on-screen restore');
        // MUTATION: deleting the `resetOverrides(...)` call in `_runFill` fails the line above.
        // MUTATION: moving the on-screen re-fetch below `_afterFill` fails the tail assertion.
        // MUTATION: moving `updateRosterHint()` above `_afterFill` fails it too.
    });

    // Written first, it sat changed under the form while the rest were read, and a figure typed in those seconds was
    // refused as changed in another tab.
    test('the payslip on screen is filled LAST, and the receipt still names them in order', async () => {
        const onScreen = TY_PERIODS[2];
        _periodSelectValue = String(onScreen.num);
        _suggest = () => ({ otH: 3, otM: 0 });
        render();
        await clickFill(fillButton());
        const loop = _events.slice(0, _events.indexOf('reset')).filter((e) => e.startsWith('fetch:'));
        assert.equal(loop.at(-1), `fetch:${onScreen.num}`, loop.join(' '));
        const named = _afterFillReceipts[0].filled.map((/** @type {any} */ p) => p.num);
        assert.deepEqual(named, [...named].sort((a, b) => a - b));
    });

    test('a failed restore does not stop the receipt reaching the member', async () => {
        // The re-fetch is wrapped: the hint bar showing base-only is a degradation, not a reason to
        // throw away a fill that happened.
        _suggest = () => ({ otH: 3, otM: 0 });
        let calls = 0;
        _fetch = async () => { calls++; if (calls > 13) throw new Error('offline'); return 'loaded'; };
        render();
        await clickFill(fillButton());
        assert.match(_block.innerHTML, /yearso-receipt/, 'the fill still reports itself');
        assert.ok(_events.includes('afterFill'));
    });

    test('nothing runs at all without a signed-in member', async () => {
        // `_runFill` returns before touching the button when `getLoggedMember()` is null. Worth
        // pinning because the guard is the only thing between a null member and a fill loop that
        // would fetch overrides for nobody.
        render();
        const btn = fillButton();
        const handler = _block._on.click?.[0];
        btn.closest = (/** @type {string} */ s) => (s === '#fillYearBtn' ? btn : null);
        // Re-point the session at a name the roster does not hold, so the REAL lookup returns null.
        _session.name = 'Z. Nobody';
        handler({ target: btn });
        await settle();
        assert.deepEqual(_events, [], 'no fetch, no coordinator, no hint');
        assert.equal(btn.disabled, false, 'and the button is never disabled');
    });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// E. WHERE FOCUS GOES WHEN A FILL ENDS (paycalc-2-18)
// ════════════════════════════════════════════════════════════════════════════════════════════════
//
// The rebuild that drops focus is a browser matter, proved in e2e/paycalc-cards.spec.js. What runs
// here is the DECISION at the end of a fill: the receipt takes focus only when focus has nowhere else
// to be, and never from a field the member moved to while the fill was running. The block gains just
// enough to hold focus: `contains`, and a `querySelector` answering with stand-ins whose `focus()`
// moves `document.activeElement`.

describe('where focus goes when a fill ends', () => {
    const doc = /** @type {any} */ (global.document);
    /** @type {any} */ let receipt;
    beforeEach(() => {
        doc.body = { tag: 'body' };
        doc.activeElement = doc.body;
        receipt = { tag: 'receipt', focus() { doc.activeElement = this; } };
        const button = { tag: 'button', focus() { doc.activeElement = this; } };
        _block.contains = (/** @type {any} */ a) => a === receipt || a === button;
        _block.querySelector = (/** @type {string} */ sel) => (
            sel === '.yearso-receipt' ? (/yearso-receipt/.test(_block.innerHTML) ? receipt : null)
                : sel === '#fillYearBtn' ? (/id="fillYearBtn"/.test(_block.innerHTML) ? button : null) : null);
        _suggest = () => ({ otH: 3, otM: 0 });
    });
    afterEach(() => { delete doc.activeElement; delete doc.body; });

    test('the receipt KEEPS focus through the further rebuilds that follow a fill', async () => {
        // The page re-prices the back-pay lump after a fill (a recalculation) and then recalculates
        // again, so a fill ends in two rebuilds — and in a browser each one drops focus off the node it
        // replaces. Handing the second one's focus to the button moved it off the receipt being read.
        const html = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(_block, 'innerHTML'));
        Object.defineProperty(_block, 'innerHTML', {
            get: html.get,
            set(/** @type {string} */ v) {
                if (_block.contains(doc.activeElement)) doc.activeElement = doc.body;
                html.set?.call(this, v);
            },
        });
        initYearCard({ afterFill: () => { render(); render(); } });
        render();
        await clickFill(fillButton());
        assert.equal(doc.activeElement, receipt, 'the second rebuild hands focus back to the receipt');
    });

    test('a member who moved to another field while the fill ran keeps their place', async () => {
        render();
        const handler = _block._on.click?.[0];
        handler({ target: fillButton() });            // the fill starts and waits on its first fetch…
        const elsewhere = { tag: 'input' };
        doc.activeElement = elsewhere;                // …while the member goes on typing hours
        await settle();
        assert.ok(_afterFillReceipts.length === 1, 'precondition: the fill finished');
        assert.equal(doc.activeElement, elsewhere, 'the end of a fill must not pull focus out of a field in use');
    });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// F. THE FILL KEEPS TO THE PAYSLIPS THE PAGE CAN PRICE (17 Nov 2026)
// ════════════════════════════════════════════════════════════════════════════════════════════════
//
// "Not entered yet" leaves out a payslip worked under a role with no rates, and the fill wrote it
// anyway: a member moved into management had the payslips from the move filled and named in the
// receipt, though no surface of the page will ever price them. The rule is paycalc-fill-year.test.mjs's;
// this is the WIRING — the real `isPeriodPriced`, asked by the real fill, for a member the roster gives
// a role with no rates part-way through the year. An invented member, pushed for the case and taken away.

describe('the fill keeps to the payslips the page can price', () => {
    test('a member moved into management mid-year: payslips from the move are neither filled nor named', async () => {
        const { teamMembers } = await import('../roster-data.js');
        const until = new Date(2025, 9, 31);                                  // last day as a CEA: Fri 31 Oct 2025
        const member = { name: 'Q. Example', currentWeek: 1, rosterType: 'fixed', role: 'Management',
            roleHistory: [{ role: 'CEA', until }] };
        teamMembers.push(member);
        _session.name = member.name;
        try {
            _suggest = () => ({ otH: 3, otM: 0 });
            render();
            await clickFill(fillButton());
            const written = TY_PERIODS.filter((/** @type {any} */ p) => localStorage.getItem(periodKey(p.num)) !== null);
            const before = TY_PERIODS.filter((/** @type {any} */ p) => p.cutoff <= until);
            assert.ok(before.length > 0 && before.length < TY_PERIODS.length, 'premise: the move falls inside the year');
            assert.deepEqual(written.map((/** @type {any} */ p) => p.num), before.map((/** @type {any} */ p) => p.num),
                'a payslip with a day under a role with no rates was written');
            const receipt = _afterFillReceipts[0];
            assert.ok(receipt, 'premise: the fill finished');
            const named = [...receipt.filled, ...receipt.checked, ...receipt.unreached, ...receipt.corrupt, ...receipt.unsaved];
            assert.ok(named.every((/** @type {any} */ p) => p.cutoff <= until), 'the receipt named a payslip the page cannot price');
            // …and the totals say how many payslips they leave out: said by nothing else on the page, and by no test
            // until 24 Dec 2026 (the line could be deleted with every pay suite green).
            const left = TY_PERIODS.length - before.length;
            assert.match(_block.innerHTML, /yearso-row/, 'premise: there are totals');
            assert.match(_block.innerHTML, new RegExp(`These figures leave out ${left} payslips worked in a grade this calculator has no rates for\\.`));
        } finally {
            teamMembers.splice(teamMembers.indexOf(member), 1);
        }
    });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// G. THE PREMIUM IN THE YEAR IT IS PAID — THE PRIOR YEAR'S, NEVER THE YEAR ON SCREEN'S
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** Every `≈ £` row of a rendered block, in order, as numbers. @param {string} html */
const rowsOf = (html) => [...html.matchAll(/data-row="yso-\w+"><span class="lbl">[^<]*<\/span><span class="val">≈ £([\d,]+\.\d\d)/g)]
    .map(m => Number(m[1].replace(/,/g, '')));

describe('the premium paid in January 2027 is the 2025/26 one', () => {
    const TY2627 = /** @type {any} */ (CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
    const TY2526 = TY;
    const JAN = /** @type {any} */ (periodsInTaxYear(TY2627, getPeriods()).find((/** @type {any} */ p) => p.payday.getMonth() === 0));
    beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: new Date(2027, 1, 10, 12) }); });
    afterEach(() => { mock.timers.reset(); });

    /** The 2026/27 block's words, with each year's premium ticked or not.
     *  @param {{ prior?: boolean, viewed?: boolean }} o */
    const blockWith = ({ prior = false, viewed = false }) => {
        _store.clear();
        enter(JAN.num);
        _store.set(hppEstKey(TY2526), '1000'); _store.set(hppIncKey(TY2526), prior ? '1' : '0');
        _store.set(hppEstKey(TY2627), '5000'); _store.set(hppIncKey(TY2627), viewed ? '1' : '0');
        render({ ty: TY2627 });
        return _block.innerHTML;
    };

    // THE FIGURES, WORKED BY HAND (2026/27, a CEA on 1257L and Plan 2; the thresholds are PAYCALC_REFERENCE.md's,
    // each a thirteenth of the year's). January's payslip holds 5 hours of overtime: 140h × £21.49 = £3,008.60, +
    // London £286.10, + 5h × £21.49 × 1.25 = £134.3125, less the £151.86 pension = £3,277.15 Taxable Pay.
    //   Tax: £3,277.15 − £966.92 = £2,310 (whole pounds) × 20% = £462.00.
    //   NI:  (£3,277.15 − £968) × 8% = £184.73.          Student Loan: (£3,277.15 − £2,260.38) × 9% = £91 (pounds).
    //   Take-home £3,277.15 − £462.00 − £184.73 − £91.00 = £2,539.42.
    // The £1,000 premium on top: £4,277.15 Taxable Pay. Tax £2,900 × 20% + (£3,310 − £2,900) × 40% = £744.00; NI
    // (£3,868 − £968) × 8% + (£4,277.15 − £3,868) × 2% = £240.18; Student Loan £2,016.77 × 9% = £181. Take-home £3,111.97.
    const WITHOUT = [3277.15, 462.00, 184.73, 91.00, 2539.42];
    const WITH    = [4277.15, 744.00, 240.18, 181.00, 3111.97];

    test('ticking the PRIOR year\'s premium moves the totals by exactly its £1,000; ticking the year on screen\'s does not', () => {
        assert.ok(JAN && JAN.payday < new Date(), 'premise: the January payslip is paid on the pinned clock');
        const none = blockWith({});
        assert.deepEqual(rowsOf(none), WITHOUT, 'Taxable Pay, Income Tax, NI, Student Loan, Take-home — no premium');
        assert.deepEqual(rowsOf(blockWith({ prior: true })), WITH, 'the 2025/26 premium, paid in January 2027, joins the 2026/27 totals');
        assert.equal(blockWith({ viewed: true }), none, 'the 2026/27 premium is paid in January 2028 — never in these totals');
    });

    // WHAT THE COORDINATOR HANDS THE CARD REACHES THE TOTALS (test audit, 22 Dec 2026). `computeYearSoFar` is pinned
    // for a postgraduate loan, a loan repaid part-way and a back-pay lump — handed them directly. The card's own
    // line that passes them on had no test: it could drop `bpLump` or `slPaidOffFromP`, or send `pgLoan: false`,
    // with every pay suite green, and the year's totals then disagreed with the result card above them. Worked by
    // hand on the January payslip above (£3,277.15 Taxable Pay, tax £462.00, NI £184.73, Plan 2 £91):
    //   a Postgraduate Loan too: (£3,277.15 − £1,615.38) × 6% = £99 (pounds) → loans £190, take-home £2,440.42;
    //   the loans repaid from this payslip on: nothing deducted, and no row → take-home £2,630.42;
    //   a £500 back-pay lump on it: £3,777.15 Taxable Pay; tax £2,810 × 20% = £562.00; NI (£3,777.15 − £968) × 8% =
    //     £224.73; Plan 2 (£3,777.15 − £2,260.38) × 9% = £136 → take-home £2,854.42.
    // @guards year-card-back-pay, year-card-loan-stop, year-card-postgrad-loan
    test('the loan settings and the back-pay lump the card is handed are the ones it totals', () => {
        const rows = (/** @type {any} */ over) => { _store.clear(); enter(JAN.num); render({ ty: TY2627, ...over }); return rowsOf(_block.innerHTML); };
        assert.deepEqual(rows({}), WITHOUT, 'premise: January as worked above');
        assert.deepEqual(rows({ pgLoan: true }), [3277.15, 462.00, 184.73, 190.00, 2440.42], 'a Postgraduate Loan beside Plan 2');
        assert.deepEqual(rows({ slPaidOffFromP: JAN.num }), [3277.15, 462.00, 184.73, 2630.42], 'repaid from this payslip on');
        assert.deepEqual(rows({ slPaidOffFromP: JAN.num + 1 }), WITHOUT, 'repaid from the NEXT payslip: this one still pays');
        assert.deepEqual(rows({ bpLump: { pNum: JAN.num, amount: 500 } }), [3777.15, 562.00, 224.73, 136.00, 2854.42], 'a £500 lump on this payslip');
        assert.deepEqual(rows({ bpLump: { pNum: JAN.num + 1, amount: 500 } }), WITHOUT, 'a lump on another payslip is not on this one');
    });

    // paycalc-3-3: the card read the tick UNCHECKED (`lsGet` answers null on a refused read), so a refused
    // read dropped a ticked premium from the totals with nothing said, while the result card — which reads
    // the same payslip CHECKED — still added it. It now asks the result card's own reader.
    test('a REFUSED read of the premium\'s tick is said, never priced as "no premium"', () => {
        const ticked = blockWith({ prior: true });
        assert.doesNotMatch(ticked, /Couldn’t read your January payslip’s Holiday Pay Premium/, 'premise: a read that works says nothing');
        _refuseRead.add(hppIncKey(TY2526));
        try {
            const refused = blockWith({ prior: true });
            assert.match(refused, /Couldn’t read your January payslip’s Holiday Pay Premium, so these figures may leave it out\./);
            // Not "different from the ticked block", which the warning alone makes true: the totals are exactly
            // the ones without the premium, as the warning says.
            assert.deepEqual(rowsOf(refused), WITHOUT, 'the premium is not in totals the card could not read');
        } finally { _refuseRead.clear(); }
    });
});

// ── THE PREMIUM TICKED ON A DECEMBER VISIT IS IN THE YEAR'S PROJECTION (owner, 16 Dec 2026) ──────────
// January's payslip is not paid yet in December, and the projection added a lump only inside the loop
// over PAID payslips — so the ticked premium was missing from "take-home ≈ … for the year" until January.
// Through the rendered card: the projection's £ moves by the lump; the "so far" rows do not.
describe('a ticked premium still to be paid this tax year is in the rendered projection', () => {
    const TY2627 = /** @type {any} */ (CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
    const TY2526 = TY;
    const periods = periodsInTaxYear(TY2627, getPeriods());
    const JAN = /** @type {any} */ (periods.find((/** @type {any} */ p) => p.payday.getMonth() === 0));
    const NOV = /** @type {any} */ (periods.find((/** @type {any} */ p) => p.payday.getMonth() === 10));
    beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 20, 12) }); });
    afterEach(() => { mock.timers.reset(); });

    /** The 2026/27 block's `≈ £` rows, in order, and its projection's figure. @param {boolean} ticked */
    const figures = ticked => {
        _store.clear();
        enter(NOV.num);
        _store.set(hppEstKey(TY2526), '1000'); _store.set(hppIncKey(TY2526), ticked ? '1' : '0');
        render({ ty: TY2627 });
        const html = String(_block.innerHTML);
        const proj = /take-home ≈ <strong>£([\d,]+\.\d\d)<\/strong>/.exec(html);
        return { rows: rowsOf(html), proj: proj ? Number(proj[1].replace(/,/g, '')) : null };
    };

    // WORKED BY HAND (the section above has the thresholds). November's payslip is priced as January's is there: a
    // £2,539.42 take-home, so the year projects at 13 × £2,539.42 = £33,012.46. January's payslip is not entered, so
    // the premium is priced on its contracted pay alone: 140h × £21.49 + £286.10 London − £151.86 pension = £3,142.84,
    // and the £1,000 on top adds £255 tax (£2,175 → £3,175 taxable: £2,900 at 20% and £275 at 40%, less £435), £63.51
    // NI (£232.00 + £5.50 above £3,868, less £173.99) and £90 Student Loan: £1,000 − £408.51 = £591.49 net.
    test('the projection rises by exactly the premium\'s net; the take-home so far does not', () => {
        assert.ok(JAN && JAN.payday > new Date(), 'premise: January\'s payslip is still to come on the pinned clock');
        const off = figures(false), on = figures(true);
        assert.deepEqual(off.rows, [3277.15, 462.00, 184.73, 91.00, 2539.42], 'premise: November as worked above');
        assert.deepEqual(on.rows, off.rows, 'a lump not yet paid moved the "so far" rows');
        assert.equal(off.proj, 33012.46, 'thirteen payslips like November');
        assert.equal(on.proj, 33603.95, 'the ticked £1,000 premium moved the year by other than its £591.49 net');
    });
});

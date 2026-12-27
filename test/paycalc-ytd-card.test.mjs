// @ts-check
// @lane unit
/**
 * paycalc-ytd-card.test.mjs — the Year to Date card's anchor on the page (paycalc-ytd-card.js).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-ytd-card.test.mjs
 *
 * The module owns no rule: `ytdSourceToStamp`, `buildYtdSourceSelect` and `ytdAnchorStatus`
 * (paycalc-ytd-source.js) decide, and their own suites hold them. What can go wrong HERE is the
 * carrying — a guard read off the wrong box, a stamp worked out and never recorded, a chip left
 * holding the last payslip's words — so each is asserted through the real rules against a fake DOM,
 * with only the leaves (Firebase, storage, the roster) stubbed.
 */
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// The REAL ls.js over memory storage; `_fail` holds keys whose read storage refuses (`lsGetChecked` → `ok: false`).
const { store: _ls, refuse: { read: _fail } } = installMemoryStorage();
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getRosterSuggestion: async () => ({}), fetchOverridesForPeriod: async () => {} },
});
const _realRosterData = await import('../roster-data.js?real');   // spread first: only what is named is replaced
mock.module('../roster-data.js', { namedExports: { ..._realRosterData, teamMembers: [], getBankHolidays: () => [] } });   // No bank holidays (paycalc-periods.js reads them here since bhsForYear moved there, Nov 2026).

/** A fake element: a value, text, a class set, and children a select's `options` can list. */
function el(value = '') {
    const cls = new Set();
    /** @type {any[]} */ let kids = [];
    return {
        value, textContent: '', label: '', selected: false,
        set innerHTML(/** @type {string} */ v) { kids = []; this._h = v; }, get innerHTML() { return this._h ?? ''; },
        /** @type {string|undefined} */ _h: undefined,
        appendChild(/** @type {any} */ c) { kids.push(c); return c; },
        get options() { return kids.flatMap(k => (k.options.length ? k.options : [k])); },
        setAttribute() {}, dispatchEvent() { return true; },
        /** @type {Record<string, Function[]>} */ _on: {},
        addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { (this._on[type] ??= []).push(fn); },
        /** Run what the module wired for `type`, as the browser would. */
        fire(/** @type {string} */ type, /** @type {any} */ ev = {}) { for (const fn of this._on[type] ?? []) fn(ev); },
        classList: {
            toggle(/** @type {string} */ c, /** @type {boolean} */ on) { if (on) cls.add(c); else cls.delete(c); },
            contains: (/** @type {string} */ c) => cls.has(c),
        },
    };
}
/** @type {Record<string, any>} */ let els;
/** @type {any} */ (globalThis).document = {
    getElementById: (/** @type {string} */ id) => els[id] ?? null,
    createElement: () => el(),
};

const { ytdHasFigures, refreshYtdSrc, updateYtdNote, wireYtdCard } = await import('../paycalc-ytd-card.js');
const { ytdSrcKey } = await import('../paycalc-migrations.js');
const { getPeriods, CONFIG } = await import('../paycalc-periods.js');
const { YTD_SRC_EARLY } = await import('../paycalc-ytd-source.js');
const TY26 = /** @type {any} */ (CONFIG.TAX_YEARS.find((/** @type {any} */ t) => t.label === '2026/27'));
const P = (/** @type {number} */ n) => /** @type {any} */ (getPeriods().find((/** @type {any} */ p) => p.num === n));

beforeEach(() => {
    _ls.clear();
    _fail.clear();
    els = { ytdPay: el(), ytdTax: el(), ytdUptoNote: el(), ytdStatusChip: domFrom('<span></span>').document.querySelector('span') };
});

describe('the one guard: does either box hold figures?', () => {
    test('either box, after trimming — and neither means none', () => {
        assert.equal(ytdHasFigures(), false);
        els.ytdPay.value = '   ';
        assert.equal(ytdHasFigures(), false, 'spaces are not a figure');
        els.ytdTax.value = '2,100.00';
        assert.equal(ytdHasFigures(), true, 'the Tax Paid box alone');
        els.ytdTax.value = ''; els.ytdPay.value = '21,000';
        assert.equal(ytdHasFigures(), true, 'the Taxable Pay box alone');
    });
});

describe('the note and the chip carry ytdAnchorStatus, and are rewritten on every run', () => {
    test('figures in use on the payslip after their source: the live note and the green chip', () => {
        els.ytdPay.value = '21000'; els.ytdTax.value = '2100';
        updateYtdNote(TY26, P(59), 58, true, '1257L');
        assert.match(els.ytdUptoNote.innerHTML, /\S/, 'a note is written');
        assert.equal(els.ytdUptoNote.classList.contains('ytd-upto-note--live'), true);
        assert.equal(els.ytdStatusChip.classList.contains('ytd-status-chip--live'), true);
        // The next run, on a payslip they are not used on: the same targets, the other words.
        updateYtdNote(TY26, P(61), 58, false, '1257L');
        assert.equal(els.ytdStatusChip.classList.contains('ytd-status-chip--live'), false, 'never left holding "in use"');
        assert.equal(els.ytdUptoNote.classList.contains('ytd-upto-note--live'), false);
    });
    // Release 3 (C5): the payslip they came from points on, in the sunken tone; "For the premium" from the SAVED source.
    test('the source payslip\'s chip is the plain tone, and the next run takes it off again', () => {
        els.ytdPay.value = '21000'; els.ytdTax.value = '2100';
        updateYtdNote(TY26, P(58), 58, false, '1257L');
        assert.equal(els.ytdStatusChip.textContent, '→ your 18 Dec payslip');
        assert.equal(els.ytdStatusChip.classList.contains('ytd-status-chip--plain'), true);
        assert.equal(els.ytdStatusChip.classList.contains('ytd-status-chip--live'), false);
        updateYtdNote(TY26, P(61), 58, false, '1257L');
        assert.equal(els.ytdStatusChip.classList.contains('ytd-status-chip--plain'), false, 'never left holding the plain tone');
    });
    test('"For the premium" is shown from the source handed in, and hidden with none', () => {
        els.ytdPremiumPart = el(); els.ytdPremiumNote = el();
        els.ytdPay.value = '21000'; els.ytdTax.value = '2100';
        updateYtdNote(TY26, P(61), 58, false, '1257L', false, 'ytd');
        assert.equal(els.ytdPremiumPart.hidden, false);
        assert.match(els.ytdPremiumNote.innerHTML, /Used by your 2026\/27 rough estimate/);
        assert.equal(els.ytdPremiumNote.classList.contains('ytd-premium-note--used'), true);
        updateYtdNote(TY26, P(61), 58, false, '1257L', false, 'hours');
        assert.match(els.ytdPremiumNote.innerHTML, /^Not used:/);
        assert.equal(els.ytdPremiumNote.classList.contains('ytd-premium-note--used'), false);
        // Tax Paid alone: the rough estimate has nothing to read, so no ✓ — read off the Taxable Pay box, not "either box".
        els.ytdPay.value = ''; els.ytdTax.value = '2100';
        updateYtdNote(TY26, P(61), 58, false, '1257L', false, 'ytd');
        assert.doesNotMatch(els.ytdPremiumNote.innerHTML, /✓/);
        assert.equal(els.ytdPremiumNote.classList.contains('ytd-premium-note--used'), false);
        els.ytdPay.value = '0';
        updateYtdNote(TY26, P(61), 58, false, '1257L', false, 'ytd');
        assert.equal(els.ytdPremiumNote.classList.contains('ytd-premium-note--used'), false, '£0 is nothing to read (ytdRoughHpp: taxable > 0)');
        updateYtdNote(TY26, P(61), 58, false, '1257L');
        assert.equal(els.ytdPremiumPart.hidden, true, 'no source handed in (no estimate on screen): the part is hidden');
    });
    // Review, 22 Dec 2026. Under a code that works each payslip out alone the note said "used only on your 20 Nov
    // payslip … To use them on this one, copy …" on every payslip but two, and it offered the copy under codes the
    // take-home line stays quiet for (unrecognised, NT, flat-rate).
    test('a code that never uses them says so on every payslip, and a copy is offered only where the take-home line asks', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 10) });   // the 18 Dec payslip (59) is in hand, 15 Jan's (60) is next
        els.ytdPay.value = '21000'; els.ytdTax.value = '2100';
        const said = (/** @type {number} */ p, /** @type {string} */ code) => { updateYtdNote(TY26, P(p), 57, false, code); return els.ytdUptoNote.innerHTML; };
        assert.match(said(60, '1257L'), /used only on your <strong>20 Nov payslip<\/strong>\..* copy the figures from your <strong>18 Dec payslip<\/strong>/, 'the control');
        for (const p of [56, 59, 60, 61]) {
            assert.match(said(p, '1257L M1'), /works out each payslip on its own, so these figures are not used\.$/, `payslip ${p}`);
            assert.doesNotMatch(said(p, '1257L M1'), /used only on|copy the figures/, `payslip ${p}`);
        }
        for (const code of ['1182', 'NT', 'BR']) {
            assert.match(said(60, code), /used only on your <strong>20 Nov payslip<\/strong>/, code);
            assert.doesNotMatch(said(60, code), /copy the figures/, `${code}: the take-home line does not ask, so nor does the card`);
        }
    });
    test('the year’s first payslip says "you can leave these blank" only while nothing reads the boxes', () => {
        const first = P(48 + TY26.first);
        const said = (/** @type {any[]} */ ...rest) => { updateYtdNote(TY26, first, 0, false, '1257L', ...rest); return els.ytdUptoNote.innerHTML; };
        assert.equal(said(), 'This is the first payslip of 2026/27 — Year to Date starts fresh in April, so you can leave these blank.');
        const reads = 'This is the first payslip of 2026/27 — Year to Date starts fresh in April, so nothing here is used for this payslip’s tax.';
        assert.equal(said(false, 'ytd'), reads, 'the premium’s rough estimate asks for the Taxable Pay on the line below');
        els.ytdPay.value = '21000';
        assert.equal(said(false, 'ytd'), reads, 'and reads it once it is there');
        assert.equal(said(false, 'hours'), reads, 'figures in the boxes are never told they can be blank');
    });
    test('no figures: nothing to report, so the chip is emptied rather than left as it was', () => {
        els.ytdStatusChip.textContent = '✓ in use';
        updateYtdNote(TY26, P(59), 58, false, '1257L');
        assert.equal(els.ytdStatusChip.textContent, '');
        assert.equal(els.ytdUptoNote.innerHTML, '');
    });
});

describe('the source anchor: a stamp worked out is a stamp recorded', () => {
    // On 25 Nov 2026 the payslip to copy from is the 20 Nov one (P58), as the wiring block below spells out.
    test('figures with no source recorded get one — and storage holds it, not only the select', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        els.ytdSrcSelect = el();
        els.ytdPay.value = '21000';
        refreshYtdSrc(TY26);
        assert.equal(_ls.get(ytdSrcKey(TY26)), '58', 'the payslip the take-home line names is recorded');
    });
    // Figures entered before any payslip of the year could be in hand (24 Nov 2026): a LOAD must never
    // file them against the first payslip that can be — that read last year's totals as April's — but
    // the member typing figures in now is a first entry again.
    test('figures held as from no payslip of the year: a load leaves them so, typing files them afresh', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        els.ytdSrcSelect = el();
        els.ytdPay.value = '42000';
        _ls.set(ytdSrcKey(TY26), YTD_SRC_EARLY);
        refreshYtdSrc(TY26);
        assert.equal(_ls.get(ytdSrcKey(TY26)), YTD_SRC_EARLY, 'a load files nothing');
        refreshYtdSrc(TY26, { typed: true });
        assert.equal(_ls.get(ytdSrcKey(TY26)), '58', 'typed in now, they are a first entry');
    });
    // UNREAD IS NOT "NO SOURCE" (review of v27.61): the stamp wrote a payslip over the member's recorded
    // source — or over their '0', the figures un-anchored — whenever one read of it failed.
    test('a source that could not be read: nothing is stamped, and the load says it did not read', () => {
        els.ytdSrcSelect = el();
        els.ytdPay.value = '21000';
        _ls.set(ytdSrcKey(TY26), '0');
        _fail.add(ytdSrcKey(TY26));
        assert.equal(refreshYtdSrc(TY26), false);
        assert.equal(_ls.get(ytdSrcKey(TY26)), '0', 'the un-anchor stands');
        _fail.clear();
        assert.equal(refreshYtdSrc(TY26), true, 'read, it answers as before');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '0');
    });
    // FIGURES UNREAD (paycalc-settings.js → updateYtdForTaxYear): the list is still this year's, as a
    // list left from another year stored one of ITS payslips as this year's source — but what the boxes
    // hold is not the member's (one box can be read and the other not), so nothing is stamped from it.
    test('figures that could not be read: the list is rebuilt for this year, and nothing is stamped', () => {
        els.ytdSrcSelect = el();
        els.ytdTax.value = '2845.20';   // the Tax Paid box read; the Taxable Pay box did not
        assert.equal(refreshYtdSrc(TY26, { figuresRead: false }), true, 'the source itself was read');
        assert.equal(_ls.has(ytdSrcKey(TY26)), false, 'no source stamped from a half-read pair');
        const nums = els.ytdSrcSelect.options.map((/** @type {any} */ o) => Number(o.value)).filter(Boolean);
        assert.ok(nums.length > 0 && nums.every((/** @type {number} */ n) => n >= 48 + TY26.first && n <= 48 + TY26.last),
            `only ${TY26.label}'s payslips: ${nums}`);
    });
    test('without the card on the page, nothing is touched', () => {
        els.ytdPay.value = '21000';
        refreshYtdSrc(TY26);
        assert.equal(_ls.has(ytdSrcKey(TY26)), false);
    });
});

// THE WIRING (out of paycalc-app.js, 25 Nov 2026): which source a typing or a pick leaves recorded.
// On 25 Nov 2026 the payslip on screen is the one being earned (paid 18 Dec, P59), and the one the
// take-home line names to copy from is the 20 Nov payslip (P58) — the source a re-type moves to.
describe('the card\'s wiring: what a typing or a pick leaves recorded', () => {
    /** Wire a fresh card over payslip 59 with `stored` as its source; returns the calls it made. */
    const wired = (/** @type {string|null} */ stored, { kept = true, locked = false } = {}) => {
        els.ytdSrcSelect = el(); els.periodSelect = el('59');
        if (stored != null) _ls.set(ytdSrcKey(TY26), stored);
        const calls = { saved: 0, priced: 0, unread: 0 };
        wireYtdCard({ saveSettings: () => { calls.saved++; return kept; }, calculate: () => { calls.priced++; },
            locked: () => locked, unread: () => { calls.unread++; } });
        return calls;
    };
    /** Type into the Taxable Pay box the way a member does: focus from outside the card, then input. */
    const type = (/** @type {string} */ v) => { els.ytdPay.fire('focus', { relatedTarget: null }); els.ytdPay.value = v; els.ytdPay.fire('input'); };

    test('figures typed AGAIN over an older source move it to the payslip the take-home line names', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        const calls = wired('55');
        els.ytdPay.value = '19000'; els.ytdTax.value = '1900';   // figures already there: a re-type
        type('21000');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '58');
        assert.deepEqual(calls, { saved: 1, priced: 1, unread: 0 }, 'the boxes are saved and the payslip re-priced');
    });

    // paycalc-3-13: the source's read was unchecked here (`lsGet` answers null on a refusal), and the checked
    // re-read's `false` was dropped — so the page priced on as if the figures had no source, and said nothing.
    test('figures typed while the source cannot be read move nothing, and the page goes unread', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        const calls = wired('55');
        els.ytdPay.value = '19000'; els.ytdTax.value = '1900';   // a re-type, which would move it
        _fail.add(ytdSrcKey(TY26));
        type('21000');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '55');
        assert.deepEqual(calls, { saved: 1, priced: 0, unread: 1 }, 'the coordinator\'s unread re-prices — as unread');
    });

    test('a source read that works, then a re-read that is refused, also goes unread — never priced on', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        const calls = wired(null);                     // no source yet: the stamp's re-read decides
        const key = ytdSrcKey(TY26);
        let reads = 0;
        // Storage refuses the SECOND read of the source only — refreshYtdSrc's checked one.
        Object.defineProperty(_fail, 'has', { configurable: true, value: (/** @type {string} */ k) => k === key && ++reads === 2 });
        try { type('21000'); } finally { delete (/** @type {any} */ (_fail)).has; }
        assert.equal(reads, 2, 'premise: both reads happened');
        assert.equal(_ls.has(key), false, 'nothing stamped');
        assert.deepEqual(calls, { saved: 1, priced: 0, unread: 1 });
    });

    test('…but typed into EMPTY boxes they come from the source already chosen', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        wired('55');
        type('21000');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '55');
    });

    test('…and a source PICKED this visit is kept, whatever is typed after it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        wired(null);
        els.ytdPay.value = '19000'; els.ytdTax.value = '1900';
        els.ytdSrcSelect.value = '55'; els.ytdSrcSelect.fire('change');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '55', 'the pick is recorded');
        type('21000');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '55', 'and not moved by the figures typed after it');
    });

    test('moving between the two boxes is ONE edit, so the second box does not re-read it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        wired('55');
        type('21000');                                              // empty boxes: not a re-type
        els.ytdTax.fire('focus', { relatedTarget: { id: 'ytdPay' } });
        els.ytdTax.value = '2100'; els.ytdTax.fire('input');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '55', 'the Tax Paid box is the same first entry');
    });

    // NOTHING WRITES WHILE ANYTHING IS UNREAD (paycalc-unread.js rule 4): the card is disabled then, and
    // these are the events that reach it past the lock.
    test('locked: typing saves nothing and stamps no source, a pick records nothing — and both still re-price', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        const calls = wired(null, { locked: true });
        type('21000');
        assert.equal(_ls.has(ytdSrcKey(TY26)), false, 'no source for figures that were not stored');
        els.ytdSrcSelect.value = '55'; els.ytdSrcSelect.fire('change');
        assert.equal(_ls.has(ytdSrcKey(TY26)), false, 'no pick stored');
        assert.deepEqual(calls, { saved: 0, priced: 2, unread: 0 });
    });

    test('figures the save did not keep get no source: one stamped for them would anchor the next ones', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        const calls = wired(null, { kept: false });
        type('21000');
        assert.equal(_ls.has(ytdSrcKey(TY26)), false);
        assert.deepEqual(calls, { saved: 1, priced: 1, unread: 0 }, 'the save was tried, and the payslip re-priced');
    });
    test('…nor is an older source moved for them', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 25, 12) });
        wired('55', { kept: false });
        els.ytdPay.value = '19000'; els.ytdTax.value = '1900';   // a re-type, which would move it
        type('21000');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '55');
    });

    test('picking the blank placeholder records "not from a payslip", never deletes the record', () => {
        const calls = wired('58');
        els.ytdSrcSelect.value = ''; els.ytdSrcSelect.fire('change');
        assert.equal(_ls.get(ytdSrcKey(TY26)), '0');
        assert.equal(calls.priced, 1, 'and the payslip is re-priced, which rewrites the note and chip');
    });
});

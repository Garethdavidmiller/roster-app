// @ts-check
// @lane unit
/**
 * paycalc-hours-inputs.test.mjs — what typing in, or leaving, one of the Hours card's own boxes does, and what a
 * Settings box re-runs, through their REAL listeners (paycalc-hours-inputs.js → wireHoursInputs, wirePayslipExtras;
 * paycalc-settings-inputs.js → wireSettingsInputs) on the page's own markup.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-hours-inputs.test.mjs
 *
 * WHICH box re-runs WHAT, and whether a save follows; the journeys are e2e/paycalc-hours-entry.spec.js's. The REAL ls.js, settings and periods, over
 * memory storage; only the Firebase leaves are stubbed. Figures invented.
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { fakeSession } from './lib/fake-session.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

const { store: _ls } = installMemoryStorage();
// session.js and paycalc-roster-suggestions.js reach firebase-client.js, which Node cannot load (paycalc-year-card.test.mjs).
fakeSession(mock);
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getOverridesFetchState: () => 'loaded', resetOverrides: () => {}, getRosterSuggestion: () => null,
        fetchOverridesForPeriod: async () => 'loaded' },
});

const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8'))?.[1] ?? '';
const { createAdjSign, wireHoursInputs, wirePayslipExtras, takeDownSatWarn } = await import('../paycalc-hours-inputs.js');
const { giveRow, isCalendars, isTouched, putOwners } = await import('../paycalc-row-owner.js');
const { wireSettingsInputs } = await import('../paycalc-settings-inputs.js');
const { getEffectiveContr } = await import('../paycalc-settings.js');
const { viewedPeriod } = await import('../paycalc-periods.js');
const { TAX_YEARS, lastPNumOf } = await import('../paycalc-calc.js');
const { SK } = await import('../paycalc-migrations.js');
const { setUnread } = await import('../paycalc-store.js');

const TY = /** @type {any} */ (TAX_YEARS.find((/** @type {any} */ t) => t.label === '2025/26'));
/** @type {Document} */ let doc;
/** @type {() => void} */ let restore;
const $ = (/** @type {string} */ id) => /** @type {any} */ (doc.getElementById(id));
/** Type `value` into box `id`, as a keystroke does. @param {string} id @param {string} value */
const type = (id, value) => { $(id).value = value; $(id).dispatchEvent(new Event('input', { bubbles: true })); };
/** Leave box `id`. @param {string} id */
const leave = id => $(id).dispatchEvent(new Event('blur'));

beforeEach(() => {
    _ls.clear(); setUnread(null);
    const d = domFrom(BODY); doc = d.document; restore = installDom(d.document, d.window);
    putOwners(new Map());
    $('periodSelect').innerHTML = `<option value="${lastPNumOf(TY)}" selected>x</option>`;
});
afterEach(() => restore());

describe('the Hours card\'s pairs', () => {
    test('a decimal typed in an hours box is split when the box is left, and saved', () => {
        let saves = 0;
        wireHoursInputs({ autosave: () => { saves++; } });
        type('sunH', '7.5');
        assert.deepEqual([isTouched('sun'), isTouched('sat')], [true, false], 'a real keystroke makes its row the member’s, and no other');
        assert.equal(saves, 1, 'typing saves as it goes');
        leave('sunH');
        assert.deepEqual([$('sunH').value, $('sunM').value], ['7', '30'], '7.5 hours is 7 hrs 30 mins');
        assert.equal(saves, 2, 'the split is saved: it changed what the boxes hold');
    });

    test('the rows an edit makes the member’s own: its own row; every row for the "none" tick; none for the adjustment', () => {
        wireHoursInputs({ autosave: () => {} });
        const theirs = (/** @type {string} */ id) => { putOwners(new Map()); type(id, '5'); return ['sat', 'sun', 'bh', 'bhOt', 'ot', 'rdw', 'box'].filter(isTouched); };
        assert.deepEqual(theirs('bhOtM'), ['bhOt']);
        assert.equal(theirs('noSpecialCheck').length, 7);
        assert.deepEqual(theirs('otherAdj'), [], 'an adjustment typed on a slow signal stopped the calendar for every row');
    });

    // 2 Jan 2027: a 0 typed over the calendar's 17h 25m left 25 minutes saved and paid; so did deleting its hours, before that.
    describe('the calendar’s figure goes as one', () => {
        /** A row as the calendar fills it, then each text typed in a box of it; what the two boxes show after each. @param {string} h @param {string} m @param {...[string, string]} steps */
        const after = (h, m, ...steps) => {
            putOwners(new Map()); $('sunH').value = h; $('sunM').value = m; giveRow('sun', 'calendar');
            return steps.map(([id, v]) => { type(id, v); return `${$('sunH').value}:${$('sunM').value}`; });
        };
        beforeEach(() => wireHoursInputs({ autosave: () => {} }));
        test('a 0 over its hours, or its hours deleted, takes its minutes', () => {
            assert.deepEqual(after('17', '25', ['sunH', '0']), ['0:']);
            assert.deepEqual(after('8', '00', ['sunH', '']), [':'], 'emptied, so the calendar may offer it again');
            assert.deepEqual(after('0', '30', ['sunM', '']), [':'], 'its 0 hours are not a 0 they typed');
            assert.deepEqual(after('0', '30', ['sunM', '0']), [':0']);
        });
        test('the start of another figure brings them back, and hours or minutes changed leave the other alone', () => {
            assert.deepEqual(after('17', '25', ['sunH', '0'], ['sunH', '08']), ['0:', '08:25']);
            assert.deepEqual(after('17', '25', ['sunH', '1'], ['sunH', ''], ['sunH', '1'], ['sunH', '16']), ['1:25', ':', '1:25', '16:25']);
            assert.deepEqual(after('17', '25', ['sunM', ''], ['sunM', '0']), ['17:', '17:0']);
            assert.deepEqual(after('0', '30', ['sunM', ''], ['sunM', '45']), [':', '0:45']);
        });
        test('minutes typed by hand are theirs, and no later 0 takes them', () => {
            assert.deepEqual(after('17', '25', ['sunM', '30'], ['sunH', '0']), ['17:30', '0:30']);
            assert.deepEqual(after('17', '25', ['sunH', '0'], ['sunM', '45'], ['sunH', '']), ['0:', '0:45', ':45']);
            after('17', '25', ['sunH', '16']);   // the calendar's row, and then a payslip where it is their own
            putOwners(new Map()); $('sunH').value = '17'; $('sunM').value = '25'; type('sunH', '0');
            assert.equal($('sunM').value, '25', 'a figure of their own');
        });
        test('what leaving the box wrote is not written over: 7.5 is 7h 30m, then 8 is 8h 30m', () => {
            after('17', '25', ['sunH', '7.5']); leave('sunH');
            assert.deepEqual([$('sunH').value, $('sunM').value], ['7', '30'], 'premise');
            type('sunH', ''); type('sunH', '8');
            assert.deepEqual([$('sunH').value, $('sunM').value, isCalendars('sun')], ['8', '30', false]);
        });
    });

    test('"7." half typed as the page is hidden stays, or "5" on coming back would make 75', () => {
        wireHoursInputs({ autosave: () => {} });
        Object.defineProperty(doc, 'hidden', { value: true, configurable: true });
        $('otH').value = '7.'; leave('otH');
        assert.equal($('otH').value, '7.');
        Object.defineProperty(doc, 'hidden', { value: false, configurable: true });
        leave('otH');
        assert.equal($('otH').value, '7');
    });

    test('a whole number left in an hours box is left alone, and nothing is saved for leaving it', () => {
        let saves = 0;
        wireHoursInputs({ autosave: () => { saves++; } });
        $('otH').value = '8'; $('otM').value = '15';
        leave('otH');
        assert.deepEqual([$('otH').value, $('otM').value, saves], ['8', '15', 0]);
    });

    test('Saturday over the contracted hours is warned while typing and capped only when the box is left', () => {
        const contr = getEffectiveContr(viewedPeriod());
        assert.ok(contr > 0, 'premise: the payslip on screen has contracted hours');
        let saves = 0;
        wireHoursInputs({ autosave: () => { saves++; } });
        type('satH', String(contr + 20));
        assert.equal($('satH').value, String(contr + 20), 'typing is never rewritten under the finger');
        assert.ok($('satWarn').classList.contains('show'), 'the warning is up');
        assert.match($('satWarn').textContent, new RegExp(`More than ${contr} hrs`));
        assert.equal(saves, 1);
        leave('satH');
        assert.deepEqual([$('satH').value, $('satM').value], [String(contr), '00'], 'capped at the contracted hours');
        assert.match($('satWarn').textContent, new RegExp(`Capped at ${contr} hrs`));
        assert.equal(saves, 2, 'the cap rewrote the boxes, so leaving saves');
        type('satH', String(contr - 1));
        assert.ok(!$('satWarn').classList.contains('show'), 'under the cap the warning comes down');
        leave('satH');
        assert.equal(saves, 3, 'leaving a box the cap did not rewrite saves nothing more than the keystroke did');
    });

    test('a separator left with nothing after it is whole hours: the minutes stay, and the box says what was priced', () => {
        let saves = 0;
        wireHoursInputs({ autosave: () => { saves++; } });
        for (const text of ['8.', '8,', '8:']) {
            $('otH').value = text; $('otM').value = '30';
            leave('otH');
            assert.deepEqual([$('otH').value, $('otM').value], ['8', '30'], text);
        }
        assert.equal(saves, 0, 'the stored figure was already 8h 30m');
    });

    test('Saturday\'s warning is about the payslip it was typed into: loading or clearing a payslip takes it down', () => {
        wireHoursInputs({ autosave: () => {} });
        type('satH', String(getEffectiveContr(viewedPeriod()) + 5));
        assert.ok($('satWarn').classList.contains('show'), 'premise: the warning is up');
        takeDownSatWarn();
        assert.ok(!$('satWarn').classList.contains('show'));
    });

    test('typing in either box of a pair makes the whole pair the member\'s: the calendar\'s gold comes off both', () => {
        wireHoursInputs({ autosave: () => {} });
        for (const cat of ['bh', 'rdw']) giveRow(cat, 'calendar');
        type('bhM', '30');
        assert.deepEqual(['bhH', 'bhM'].map(id => $(id).classList.contains('roster-suggested')), [false, false]);
        assert.deepEqual(['rdwH', 'rdwM'].map(id => $(id).classList.contains('roster-suggested')), [true, true], 'another pair keeps its own');
    });

    test('minutes past 59 are held at 59', () => {
        wireHoursInputs({ autosave: () => {} });
        type('otM', '75');
        assert.equal($('otM').value, '59');
    });

    test('the peer-training stepper counts from 0 to the payslip\'s 28 days and saves each step', () => {
        let saves = 0;
        wireHoursInputs({ autosave: () => { saves++; } });
        $('peerVal').textContent = '9';
        for (let i = 0; i < 22; i++) $('peerPlus').dispatchEvent(new Event('click'));
        assert.equal($('peerVal').textContent, '28');   // it can be every shift (owner, 1 Jan 2027); it stopped at 10
        for (let i = 0; i < 30; i++) $('peerMinus').dispatchEvent(new Event('click'));
        assert.equal($('peerVal').textContent, '0');
        assert.equal(saves, 52);
    });
});

describe('this payslip\'s adjustment and its ± sign', () => {
    test('with nothing in the box the ± button marks the sign alone: a save would keep the calendar’s figures as the member’s', () => {
        const adj = createAdjSign(); let saves = 0;
        wirePayslipExtras({ autosave: () => { saves++; }, adj });
        $('adjSignBtn').dispatchEvent(new Event('click'));
        assert.deepEqual([adj.negative, $('adjSignBtn').textContent, $('otherAdj').value, saves], [true, '−', '', 0]);
    });

    test('a typed minus becomes the sign, and the box keeps the plain amount', () => {
        const adj = createAdjSign(); let saves = 0;
        wirePayslipExtras({ autosave: () => { saves++; }, adj });
        type('otherAdj', '-150');
        assert.equal(adj.negative, true);
        assert.equal($('otherAdj').value, '150');
        assert.equal($('adjSignBtn').textContent, '−');
        assert.match($('adjSignBtn').getAttribute('aria-label'), /^Takes off pay/);
        assert.equal(saves, 1);
        type('otherAdj', '175');
        assert.equal(adj.negative, true, 'a positive figure typed after does not flip it back: the button is the sign');
    });

    test('the ± button flips the sign and saves; the loaded sign is painted by the coordinator through the same object', () => {
        const adj = createAdjSign(); let saves = 0;
        wirePayslipExtras({ autosave: () => { saves++; }, adj });
        $('otherAdj').value = '20';
        $('adjSignBtn').dispatchEvent(new Event('click'));
        assert.deepEqual([adj.negative, $('adjSignBtn').textContent, $('otherAdj').value, saves], [true, '−', '20.00', 1]);
        adj.negative = false; adj.paint();   // as loading a payslip does
        assert.equal($('adjSignBtn').textContent, '+');
        assert.match($('adjSignBtn').getAttribute('aria-label'), /^Adds to pay/);
    });

    test('each of the payslip\'s two ticks saves the payslip', () => {
        let saves = 0;
        wirePayslipExtras({ autosave: () => { saves++; }, adj: createAdjSign() });
        $('slSkipCheck').dispatchEvent(new Event('change'));
        $('noSpecialCheck').dispatchEvent(new Event('change'));
        assert.equal(saves, 2);
    });
});

describe('the Settings card\'s boxes', () => {
    /** Wire the card, counting what each control re-runs. */
    const wired = () => {
        const seen = { calculate: 0, autosave: 0, /** @type {string[][]} */ persisted: [] };
        wireSettingsInputs({ calculate: () => { seen.calculate++; }, autosave: () => { seen.autosave++; },
            persistSetting: fields => () => { seen.persisted.push(fields); }, becomeUnread: () => {} });
        return seen;
    };

    test('a tax code typed is stored as a setting and the payslip re-priced', () => {
        const seen = wired();
        type('taxCode', '1100L');
        assert.equal(_ls.get(SK.code), '1100L', 'the setting is stored');
        assert.equal(seen.calculate, 1);
        assert.equal(seen.autosave, 0, 'a setting is not this payslip\'s save');
    });

    test('a grade chosen keeps a pension of the member’s own, and refills a box still on the usual figure', () => {
        const pick = (/** @type {string} */ g) => { $('gradeSelect').value = g; $('gradeSelect').dispatchEvent(new Event('change')); };
        wired();
        $('pensionAmt').value = '99.00';
        pick('ces');
        assert.equal($('pensionAmt').value, '99.00', 'their own figure was replaced');
        $('pensionAmt').value = '';
        pick('cea');
        assert.match($('pensionAmt').value, /^1\d\d\.\d\d$/, 'a blank one takes the usual');
    });

    test('with no loan left, "not deducted this payslip" is unticked and that one field saved', () => {
        const seen = wired();
        $('slSkipCheck').checked = true; $('pgLoanCheck').checked = false;
        $('studentLoan').value = 'none';
        $('studentLoan').dispatchEvent(new Event('change'));
        assert.equal($('slSkipCheck').checked, false);
        assert.deepEqual(seen.persisted, [['slSkip']]);
    });

    test('with a Postgraduate Loan still ticked, the skip stays as the member left it', () => {
        const seen = wired();
        $('slSkipCheck').checked = true; $('pgLoanCheck').checked = true;
        $('studentLoan').value = 'none';
        $('studentLoan').dispatchEvent(new Event('change'));
        assert.equal($('slSkipCheck').checked, true);
        assert.deepEqual(seen.persisted, [['slSkip']]);
    });

    test('this payslip\'s pension box saves the payslip, not a setting', () => {
        const seen = wired();
        type('pensionAmt', '120.00');
        assert.deepEqual([seen.autosave, seen.calculate], [1, 0]);
    });
});

// @lane hygiene
/**
 * admin-bulk-apply.test.mjs — what the week card's bulk Apply waits for, and the words that say so.
 * Run: node scripts/run-tests.mjs test/admin-bulk-apply.test.mjs   (part of `npm run test:hygiene`)
 *
 * No mocks: the rule reads the real `SUNDAY_FORBIDDEN_TYPES` (through `isForbiddenOnSunday`) and the
 * real `isSunday`, so a change to either is a change to what this greys out. The browser half — the
 * button really disabled, the line really under it — is e2e/admin-layout.spec.js.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { bulkApplyWaitingFor, bulkAppliedLine } from '../admin-bulk-apply.js';
import { SUNDAY_FORBIDDEN_TYPES } from '../override-utils.js';
import { PILL_TYPES } from '../admin-shift-types.js';

const SUN = '2026-07-12', MON = '2026-07-13', TUE = '2026-07-14';

describe('bulkApplyWaitingFor — Apply is greyed out until it can do something', () => {
    test('nothing ticked: the days are asked for, with the type too when there is none', () => {
        assert.equal(bulkApplyWaitingFor([], ''), 'Tick at least one day and choose a type',
            'nothing ticked and no type: both are asked for, in one line');
        assert.equal(bulkApplyWaitingFor([], 'annual_leave'), 'Tick the days to apply it to',
            'a type but nothing ticked: the days are asked for');
    });

    test('days ticked but no type: the type is asked for, one day or several', () => {
        assert.equal(bulkApplyWaitingFor([MON], ''), 'Choose a type for the ticked day');
        assert.equal(bulkApplyWaitingFor([MON, TUE], ''), 'Choose a type for the ticked days');
    });

    test('a working day and a type: Apply can act', () => {
        assert.equal(bulkApplyWaitingFor([MON, TUE], 'annual_leave'), '');
    });

    test('ONLY a Sunday ticked, with a type a Sunday refuses: greyed out, and the line says why', () => {
        for (const type of SUNDAY_FORBIDDEN_TYPES) {
            assert.equal(bulkApplyWaitingFor([SUN], type), 'Sunday isn’t a contracted day — tick a working day', type);
        }
    });

    test('ONLY a Sunday ticked, with a type a Sunday takes (a worked Sunday is RDW): Apply can act', () => {
        // Every pill the bulk bar can offer that the Sunday list does not name — read from the two
        // declarations, so a type moved into or out of SUNDAY_FORBIDDEN_TYPES moves here with it.
        const allowed = PILL_TYPES.filter(t => !SUNDAY_FORBIDDEN_TYPES.includes(t));
        assert.ok(allowed.includes('rdw'), 'premise: RDW is a Sunday type');
        for (const type of allowed) assert.equal(bulkApplyWaitingFor([SUN], type), '', type);
    });

    test('a Sunday AMONG working days is not a reason: the apply skips it and says so (layer 2)', () => {
        assert.equal(bulkApplyWaitingFor([SUN, MON], 'annual_leave'), '');
    });
});

describe('the days Apply leaves alone beyond Sunday — greyed out when they are all it has', () => {
    const REST = 'An absence isn’t recorded on a rest day — tick a working day';
    test('Absent with only rest days ticked, a Sunday among them or not (owner, 10 Nov 2026)', () => {
        assert.equal(bulkApplyWaitingFor([MON], 'sick', () => 'rest'), REST);
        assert.equal(bulkApplyWaitingFor([SUN, MON], 'sick', () => 'rest'), REST);
    });

    test('a working day among them: Apply can act', () => {
        assert.equal(bulkApplyWaitingFor([MON, TUE], 'sick', d => (d === MON ? 'rest' : '')), '');
    });

    test('only days before the start date, or a mix of reasons', () => {
        assert.equal(bulkApplyWaitingFor([MON, TUE], 'shift', () => 'start'), 'Nothing is recorded before their start date — tick a later day');
        assert.equal(bulkApplyWaitingFor([MON, TUE], 'sick', d => (d === MON ? 'rest' : 'start')),
            'None of the ticked days can take it — tick a working day');
    });
});

describe('bulkAppliedLine — the line Apply leaves names every day it left alone', () => {
    const fmt = (/** @type {string} */ d) => d;
    test('nothing left alone: how many days, and that they are not saved', () => {
        assert.equal(bulkAppliedLine(5, [], fmt), '5 days set below, not saved yet.');
    });

    test('a Sunday alone keeps the words it always had', () => {
        assert.equal(bulkAppliedLine(6, [{ date: SUN, why: 'sunday' }], fmt), '6 days set below, not saved yet.\nSunday skipped (not a contracted day).');
    });

    test('rest days are named, in the Absence card’s and the roster import’s words', () => {
        assert.equal(bulkAppliedLine(4, [{ date: SUN, why: 'sunday' }, { date: '2026-07-15', why: 'rest' }, { date: '2026-07-16', why: 'rest' }], fmt),
            '4 days set below, not saved yet.\nSunday skipped (not a contracted day).\n2026-07-15 and 2026-07-16 skipped: rest days on the base roster, so nothing is recorded.');
        assert.equal(bulkAppliedLine(1, [{ date: MON, why: 'rest' }], fmt),
            '1 day set below, not saved yet.\n2026-07-13 skipped: a rest day on the base roster, so nothing is recorded.');
    });

    // A working day a SAVED change set as a rest day is a rest day for Absent too — but not one "on the base
    // roster", which is what the line called it (review, Nov 2026). Said for what it is, and Apply still greys
    // out when such days are all it has.
    test('a day set as a rest day by a saved change is named as that, not as the base roster\'s', () => {
        assert.equal(bulkAppliedLine(3, [{ date: TUE, why: 'setRest' }], fmt),
            '3 days set below, not saved yet.\n2026-07-14 skipped: set as a rest day by a saved change, so nothing is recorded.');
        assert.equal(bulkAppliedLine(2, [{ date: MON, why: 'rest' }, { date: TUE, why: 'setRest' }, { date: '2026-07-15', why: 'setRest' }], fmt),
            '2 days set below, not saved yet.\n2026-07-13 skipped: a rest day on the base roster, so nothing is recorded.\n'
            + '2026-07-14 and 2026-07-15 skipped: set as rest days by a saved change, so nothing is recorded.');
        assert.equal(bulkApplyWaitingFor([MON, TUE], 'sick', d => (d === MON ? 'rest' : 'setRest')),
            'An absence isn’t recorded on a rest day — tick a working day');
    });

    // Christmas Day and Boxing Day are named as the closure, as the Absence card names them — not as
    // "a rest day on the base roster": for a member due at work the week grid's Base roster column shows
    // them as Christmas leave (owner, 18 Nov 2026), and the line sits under that column.
    test('Christmas Day and Boxing Day are named as the station’s closure, not as the base roster’s rest days', () => {
        const XMAS = '2026-12-25', BOXING = '2026-12-26', EVE = '2026-12-24';
        assert.equal(bulkAppliedLine(2, [{ date: XMAS, why: 'christmas' }, { date: BOXING, why: 'christmas' }], fmt),
            '2 days set below, not saved yet.\n2026-12-25 and 2026-12-26 skipped: the station is closed, so nothing is recorded.');
        assert.equal(bulkAppliedLine(1, [{ date: EVE, why: 'rest' }, { date: XMAS, why: 'christmas' }], fmt),
            '1 day set below, not saved yet.\n2026-12-24 skipped: a rest day on the base roster, so nothing is recorded.\n'
            + '2026-12-25 skipped: the station is closed, so nothing is recorded.');
        assert.equal(bulkApplyWaitingFor([XMAS, BOXING], 'sick', () => 'christmas'),
            'An absence isn’t recorded on Christmas Day or Boxing Day — tick a working day');
        assert.equal(bulkApplyWaitingFor([EVE, XMAS], 'sick', d => (d === XMAS ? 'christmas' : 'rest')),
            'None of the ticked days can take it — tick a working day');
    });

    test('three days take commas and an "and"; a day before the start date says so', () => {
        assert.equal(bulkAppliedLine(2, ['2026-07-13', '2026-07-14', '2026-07-15'].map(date => ({ date, why: /** @type {'start'} */ ('start') })), fmt),
            '2 days set below, not saved yet.\n2026-07-13, 2026-07-14 and 2026-07-15 skipped: before their start date, so nothing is recorded.');
    });
});

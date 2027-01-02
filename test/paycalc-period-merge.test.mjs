// @lane unit
/**
 * Unit tests for paycalc-period-merge.js — what a payslip's save may write when another tab saved it.
 * Run: node scripts/run-tests.mjs test/paycalc-period-merge.test.mjs
 *
 * The defect (Nov 2026): every save wrote the whole form, so two tabs on one payslip each wrote their
 * stale copy of the other's figures back — "Entries saved" in both, and one change gone. The merge is
 * three-way (base, disk, form) per UNIT; the browser half — two pages, one payslip — is
 * e2e/paycalc-saving.spec.js.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { planPeriodSave, periodSaveQuestion, formChangedSince, fieldsOfUnits, unitValueText, PERIOD_UNITS } from '../paycalc-period-merge.js';
import { emptyPeriodData } from '../paycalc-form-data.js';

/** A saved/read period: the empty schema with `over` on top. @param {Record<string, any>} [over] */
const period = (over = {}) => ({ ...emptyPeriodData(), pension: null, ...over });
/** The base a form was opened from. @param {Record<string, any>|null} d */
const base = (d) => ({ raw: d === null ? null : JSON.stringify(d) });
/** @param {Record<string, any>|null} d */
const raw = (d) => (d === null ? null : JSON.stringify(d));

describe('one tab — the ordinary save is unchanged', () => {
    test('storage still holds what the form was opened from: the form is written exactly as it is', () => {
        const was = period({ satH: 8 });
        const form = period({ satH: 3, otherAdj: 5 });
        const plan = planPeriodSave({ base: base(was), diskRaw: raw(was), form });
        assert.equal(plan.kind, 'write');
        assert.equal(/** @type {any} */ (plan).data, form, 'the very form object, not a merge of it');
        assert.deepEqual(/** @type {any} */ (plan).fromDisk, []);
    });
});

describe('two tabs — the three-way merge', () => {
    test('hours in one tab beside “No special-rate hours” ticked in the other: the hours stand, whichever is kept', () => {
        const was = period(), ticked = period({ noSpecialHours: true });
        const plan = /** @type {any} */ (planPeriodSave({ base: base(was), diskRaw: raw(ticked), form: period({ otH: 4 }) }));
        assert.deepEqual([plan.kind, plan.data.otH, plan.data.noSpecialHours], ['write', 4, false]);
        const back = /** @type {any} */ (planPeriodSave({ base: base(was), diskRaw: raw(period({ otH: 4, peer: 1 })), form: period({ noSpecialHours: true, peer: 2 }) }));
        assert.deepEqual([back.kind, back.mine.noSpecialHours, back.theirs.noSpecialHours], ['conflict', false, false]);
        assert.equal(/** @type {any} */ (planPeriodSave({ base: base(was), diskRaw: raw(ticked), form: period({ slSkip: true }) })).data.noSpecialHours, true, 'no hours: the tick is kept');
    });

    test('different rows: this tab\'s Sunday and the other tab\'s Saturday both survive (the reported case)', () => {
        const was = period({ satH: 8 });
        const disk = { ...was, satH: 3 };                 // tab A saved Saturday 8h → 3h
        const form = period({ satH: 8, sunH: 5 });        // tab B, still showing 8h, typed Sunday 5h
        const plan = /** @type {any} */ (planPeriodSave({ base: base(was), diskRaw: raw(disk), form }));
        assert.equal(plan.kind, 'write');
        assert.equal(plan.data.satH, 3, 'the other tab’s Saturday is kept, not the stale form’s');
        assert.equal(plan.data.sunH, 5, 'this tab’s Sunday is written');
        assert.deepEqual(plan.fromDisk, ['sat'], 'the form is told which rows to bring up to storage');
    });

    test('the same row changed to DIFFERENT figures is a conflict: nothing is picked silently', () => {
        const was = period({ satH: 8 });
        const disk = { ...was, satH: 3, sunH: 2 };
        const form = period({ satH: 6 });
        const plan = /** @type {any} */ (planPeriodSave({ base: base(was), diskRaw: raw(disk), form }));
        assert.equal(plan.kind, 'conflict');
        assert.deepEqual(plan.conflicts.map((/** @type {any} */ c) => c.unit.id), ['sat']);
        assert.equal(plan.mine.satH, 6, 'keep-mine keeps this screen’s Saturday');
        assert.equal(plan.theirs.satH, 3, 'keep-theirs keeps the stored Saturday');
        assert.equal(plan.mine.sunH, 2, 'either answer keeps the other tab’s Sunday');
        assert.equal(plan.theirs.sunH, 2);
        assert.deepEqual(plan.fromDisk, ['sun']);
    });

    test('the same row changed to the SAME figure is no conflict', () => {
        const was = period({ satH: 8 });
        const plan = planPeriodSave({ base: base(was), diskRaw: raw({ ...was, satH: 3 }), form: period({ satH: 3 }) });
        assert.equal(plan.kind, 'write');
    });

    test('an hours row is ONE unit: 3h in one tab and 8h 30m in the other never writes 3h 30m', () => {
        const was = period({ satH: 8, satM: 0 });
        const plan = /** @type {any} */ (planPeriodSave({ base: base(was), diskRaw: raw({ ...was, satM: 30 }), form: period({ satH: 3, satM: 0 }) }));
        assert.equal(plan.kind, 'conflict', 'field by field this merged to a figure nobody typed');
    });

    test('a calendar suggestion on screen is not an edit: a figure another tab typed wins over it', () => {
        const disk = period({ satH: 3 });                 // nothing was saved when this tab opened it
        const form = period({ satH: 8, sunH: 5 });        // satH is the calendar's gold suggestion
        const plan = /** @type {any} */ (planPeriodSave({ base: base(null), diskRaw: raw(disk), form, suggested: new Set(['satH', 'satM']) }));
        assert.equal(plan.kind, 'write');
        assert.equal(plan.data.satH, 3);
        assert.equal(plan.data.sunH, 5);
    });

    test('a 0 TYPED in another tab is its figure: it wins over this tab’s suggestion, is asked about beside typed hours, and never beside a blank', () => {
        const typed0 = raw(period({ sunNone: true }));   // the calendar's Sunday, never saved, with a 0 typed over it
        const shown = /** @type {any} */ (planPeriodSave({ base: base(period()), diskRaw: typed0, form: period({ sunH: 8 }), suggested: new Set(['sunH', 'sunM']) }));
        assert.deepEqual([shown.kind, shown.data.sunH, shown.data.sunNone, shown.fromDisk], ['write', 0, true, ['sun']]);
        assert.ok(fieldsOfUnits(['sun']).has('sunNone'), 'or the box is brought up to a blank');
        assert.equal(planPeriodSave({ base: base(period()), diskRaw: typed0, form: period({ sunH: 8 }) }).kind, 'conflict');
        const blank = /** @type {any} */ (planPeriodSave({ base: base(period({ sunH: 8 })), diskRaw: typed0, form: period() }));
        assert.deepEqual([blank.kind, blank.data.sunNone, blank.fromDisk], ['write', true, ['sun']], '“none in the other tab, none on this screen” is no choice: the 0 somebody typed stands');
        const mine = /** @type {any} */ (planPeriodSave({ base: base(period({ sunH: 8 })), diskRaw: raw(period()), form: period({ sunNone: true }) }));
        assert.deepEqual([mine.kind, mine.data.sunNone], ['write', true], '…whichever tab it was typed in');
    });

    test('…and the same row TYPED in this tab is a conflict', () => {
        const plan = planPeriodSave({ base: base(null), diskRaw: raw(period({ satH: 3 })), form: period({ satH: 8 }) });
        assert.equal(plan.kind, 'conflict');
    });

    test('EVERY field of the schema, absent, reads as the schema\'s own default — never as 0', () => {
        // The defaults were a restated copy of emptyPeriodData, so a field added to the schema with a
        // default other than 0 would have read, absent, as 0: a change nobody made, taken from disk.
        const full = period();
        for (const f of Object.keys(full)) {
            const older = { ...full }; delete older[f];               // a save from before the field existed
            const plan = /** @type {any} */ (planPeriodSave({ base: base(full), diskRaw: raw({ ...older, sunH: 1 }), form: full }));
            assert.equal(plan.kind, 'write', f);
            assert.deepEqual(plan.fromDisk, ['sun'], `"${f}" absent read as a change to it`);
        }
    });

    // Asked about before being replaced: broken JSON, and a list or a bare value by the same shape check every reader uses.
    test('saved entries changed into something unreadable — or a list or a bare value — are unreadable', () => {
        for (const bad of ['{not json', '[]', '[1]', '"text"', '42', 'null']) {
            assert.equal(planPeriodSave({ base: base(period()), diskRaw: bad, form: period({ sunH: 1 }) }).kind, 'unreadable', bad);
        }
    });

    test('every saved field, and the pension, belongs to exactly one unit — a new field cannot be dropped', () => {
        const fields = PERIOD_UNITS.flatMap(u => u.fields);
        assert.equal(new Set(fields).size, fields.length, 'a field in two units');
        assert.deepEqual([...fields].sort(), [...Object.keys(emptyPeriodData()), 'pension'].sort());
    });

    test('a ticked box, a pension and a payslip line merge like hours', () => {
        const was = period({ slSkip: false, pension: null, actualNet: null });
        const disk = { ...was, slSkip: true, actualNet: 1500 };
        const plan = /** @type {any} */ (planPeriodSave({ base: base(was), diskRaw: raw(disk), form: period({ pension: 0 }) }));
        assert.equal(plan.kind, 'write');
        assert.deepEqual(plan.data, period({ slSkip: true, actualNet: 1500, pension: 0 }));
        assert.deepEqual(fieldsOfUnits(plan.fromDisk), new Set(['slSkip', 'actualNet']));
    });
});

describe('two tabs — what is to be asked about, and what matched', () => {
    const plan = (/** @type {object} */ theirs, /** @type {object} */ mine) => planPeriodSave({ base: { raw: '{}' }, diskRaw: JSON.stringify(theirs), form: { ...emptyPeriodData(), pension: null, ...mine } });
    test('the same line with different hours on the payslip is asked about, and each side says its own', () => {
        const p = plan({ askAbout: 'hours rdw:0' }, { askAbout: 'hours rdw:240' });
        assert.equal(p.kind, 'conflict');
        assert.match(periodSaveQuestion(p).message, /Rest Day Working \(it shows 0 hrs\) in the other tab, Rest Day Working \(it shows 4 hrs\) on this screen/);
    });
    test('a difference the question has no words for is not asked: this screen\'s stands', () => {
        for (const [field, theirs, mine] of [['askAbout', 'hours rdw:0', 'plain rdw:0'], ['askAbout', 'hours ot:60 rdw:0', 'hours rdw:0 ot:60'], ['matched', 'bank:9.00 ni:1.00', 'ni:1.00 bank:9.00']]) {
            const p = plan({ [field]: theirs }, { [field]: mine });
            assert.equal(p.kind, 'write', `${field}: ${theirs} beside ${mine}`);
            assert.equal(/** @type {any} */ (p).data[field], mine);
        }
    });
});

describe('a clear, and damage, made in another tab', () => {
    test('a payslip cleared elsewhere is asked about — neither resurrected nor merged half-back', () => {
        const was = period({ satH: 8 });
        assert.equal(planPeriodSave({ base: base(was), diskRaw: null, form: period({ satH: 8, sunH: 5 }) }).kind, 'cleared');
    });

    test('entries this tab LOADED unreadable are replaced by typing, as the warning on screen promised', () => {
        const plan = planPeriodSave({ base: { raw: '{not json' }, diskRaw: '{not json', form: period({ sunH: 1 }) });
        assert.equal(plan.kind, 'write');
    });

    test('formChangedSince: a form with nothing of its own can follow the clear at once', () => {
        const was = period({ satH: 8 });
        assert.equal(formChangedSince(base(was), period({ satH: 8 })), false);
        assert.equal(formChangedSince(base(was), period({ satH: 8, sunH: 1 })), true);
        assert.equal(formChangedSince(base(null), period({ satH: 8 }), new Set(['satH'])), false, 'a suggestion is not an edit');
    });
});

describe('the question — plain UK English, naming the row and both figures', () => {
    const was = period({ satH: 8 });
    const one = planPeriodSave({ base: base(was), diskRaw: raw({ ...was, satH: 3 }), form: period({ satH: 6 }) });
    const two = planPeriodSave({ base: base(was), diskRaw: raw({ ...was, satH: 3, otherAdj: -12.5 }), form: period({ satH: 6, otherAdj: 4 }) });

    test('one row', () => {
        assert.deepEqual(periodSaveQuestion(one), {
            title: 'Changed in another tab',
            message: 'Another tab saved a different entry on this payslip after this one opened it. '
                + 'Rostered Saturday: 3 hrs in the other tab, 6 hrs on this screen. Which do you want to keep? '
                + 'Anything else either tab changed is kept.',
            confirmLabel: 'Keep this screen’s', cancelLabel: 'Keep the other tab’s',
        });
    });

    test('two rows, each with both figures', () => {
        assert.match(periodSaveQuestion(two).message,
            /^Another tab saved different entries .*Rostered Saturday: 3 hrs in the other tab, 6 hrs on this screen; Any other payslip adjustment: −£12\.50 in the other tab, £4\.00 on this screen\. /);
    });

    test('a clear and damage have their own question; a plain write has none', () => {
        const asked = [{ kind: 'cleared' }, { kind: 'unreadable' }].map(p => periodSaveQuestion(/** @type {any} */ (p)));
        assert.deepEqual(asked.map(q => [q.title, q.confirmLabel, q.cancelLabel]),
            [['Cleared in another tab', 'Keep this screen’s', 'Leave it cleared'], ['Changed in another tab', 'Replace them', 'Not now']]);
        assert.throws(() => periodSaveQuestion({ kind: 'write', data: {}, fromDisk: [] }));
    });

    test('calm: no exclamation marks, no "override"', () => {
        for (const q of [one, two, { kind: 'cleared' }, { kind: 'unreadable' }].map(p => periodSaveQuestion(/** @type {any} */ (p)))) {
            assert.doesNotMatch(Object.values(q).join(' '), /!|override/i);
        }
    });

    test('values said plainly', () => {
        const sat = PERIOD_UNITS[0], tick = /** @type {any} */ (PERIOD_UNITS.find(u => u.id === 'slSkip'));
        const pen = /** @type {any} */ (PERIOD_UNITS.find(u => u.id === 'pension'));
        assert.equal(unitValueText(sat, { satH: 1, satM: 30 }), '1 hr 30 mins');
        assert.equal(unitValueText(sat, { satH: 0, satM: 1 }), '1 min');
        assert.equal(unitValueText(sat, {}), 'none');
        assert.equal(unitValueText(tick, { slSkip: true }), 'ticked');
        assert.equal(unitValueText(pen, { pension: null }), 'the usual amount');
        assert.equal(unitValueText(pen, { pension: 0 }), '£0.00');
        const tax = /** @type {any} */ (PERIOD_UNITS.find(u => u.id === 'actualTax'));
        assert.deepEqual([null, 0].map(actualTax => unitValueText(tax, { actualTax })), ['blank', '£0.00'], 'no tax figure typed is not £0 of tax');
        assert.ok(PERIOD_UNITS.every(u => u.label), 'every row the question can be about has a name to ask it by');
        assert.deepEqual(PERIOD_UNITS.filter(u => u.kind !== 'hours').map(u => [u.id, unitValueText(u, { [u.fields[0]]: 2 }), unitValueText(u, { [u.fields[0]]: 0 })]),
            [['peer', '2 days', 'none'], ['noSpecialHours', 'ticked', 'not ticked'], ['slSkip', 'ticked', 'not ticked'], ['otherAdj', '£2.00', 'none'],
                ...['pension', 'actualNet', 'actualGross', 'actualPension', 'actualTax', 'actualNi'].map(id => [id, '£2.00', '£0.00']), ['askAbout', 'nothing', 'nothing'], ['matched', 'nothing', 'nothing']]);
        const ask = /** @type {any} */ (PERIOD_UNITS.find(u => u.id === 'askAbout'));
        assert.equal(unitValueText(ask, { askAbout: 'hours rdw:-135' }), 'Rest Day Working (it shows 2 hrs 15 mins taken back)');
        assert.deepEqual(['hours rdw:0 ot:330', 'hpp:0', 'hours rate:21486 rdw:0', null].map(askAbout => unitValueText(ask, { askAbout })), ['Overtime (it shows 5 hrs 30 mins) and Rest Day Working (it shows 0 hrs)', 'your Holiday Pay Premium', 'your hourly rate (it shows £21.49) and Rest Day Working (it shows 0 hrs)', 'nothing']);
        // A line taken as the payslip's ("Use £…"): by its name and how far out. Pence are rounding, and a line without the adjustment box's figure is not read at all.
        assert.deepEqual(['hours rdw:0 basic:-24636 london:1250 other:-23386', 'basic:5000 other:5000', 'hours basic:-5 other:-5', 'hours basic:-24636'].map(askAbout => unitValueText(ask, { askAbout })),
            ['Rest Day Working (it shows 0 hrs), Basic Pay (£246.36 less on it) and London Allowance (£12.50 more on it)', 'Basic Pay (£50.00 more on it)', 'nothing', 'nothing']);
        const matched = /** @type {any} */ (PERIOD_UNITS.find(u => u.id === 'matched'));
        assert.equal(unitValueText(matched, { matched: 'bank:3301.93 total:4000.00 pension:151.86 tax:412.20 ni:209.80' }),
            'take-home at £3,301.93, pay before tax at £4,000.00, pension at £151.86, tax at £412.20 and National Insurance at £209.80', 'every one the check keeps, by name');
    });
});

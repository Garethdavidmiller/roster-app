// @ts-check
// @lane unit
/**
 * admin-week-plan.test.mjs — what one press of Change a Shift's Save would do, decided once (admin-week-plan.js).
 * Run with: node scripts/run-tests.mjs test/admin-week-plan.test.mjs   (part of test:unit)
 *
 * The rules it puts together have suites of their own. Here: that each is asked of the right days and records, and which days stop the save.
 * Save and the preview held to each other: e2e/admin-random-steps.spec.js. Names are invented.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { teamMembers, getBaseShift, CONFIG } from '../roster-data.js';
import { formatISO, parseISODate } from '../date-format.js';
import { formatDisplay } from '../admin-period-dates.js';
import { winnersByDate } from '../override-utils.js';
import { manualOverrideId } from '../override-id.js';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';
import { shiftsAround, weekPlan } from '../admin-week-plan.js';
import { canOverride } from '../admin-shift-rules.js';

serveInventedRows(teamMembers, [inventedRow({ name: 'Q. Fixedexample', rosterType: 'fixed' }), inventedRow({ name: 'S. Siexample', currentWeek: 17 }),
    inventedRow({ name: 'N. Newexample', rosterType: 'fixed', startDate: new Date(2026, 5, 17) }),
    ...Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, w) => inventedRow({ name: `Y. Year${w}`, currentWeek: w + 1 }))]);
/** Nobody on the roster, so every neighbouring day reads as rest and only what a test puts there is worked. */
const NOBODY = 'NONEXISTENT', FIXED = 'Q. Fixedexample';

/**
 * The plan for a week whose rows ask for `toSave`. @param {any[]} toSave
 * @param {{ memberName?: string, overrides?: any[], removed?: string[], refused?: any[], swapAnswers?: Map<string, boolean>, mayOverride?: boolean, whose?: 'their'|'your', figures?: any, drawn?: Map<string, any> }} [o]
 */
const plan = (toSave, { memberName = NOBODY, overrides = [], removed = [], refused = [], swapAnswers = new Map(), ...rest } = {}) => weekPlan({
    asked: { toSave, toDelete: removed, errors: [], refused, swapAnswers }, memberName, formatDate: formatDisplay,
    ovByDate: winnersByDate(overrides, memberName), overrides, removed, ...rest });
/** What `memberName` works on `iso` once the save is in. */
const works = (/** @type {string} */ memberName, /** @type {string} */ iso, /** @type {any[]} */ overrides, /** @type {any[]} */ toSave = [], /** @type {string[]} */ removed = []) =>
    shiftsAround({ memberName, toSave, removed, overrides }).after(iso);
const shift = (/** @type {string} */ date, /** @type {string} */ value, type = 'shift') => ({ date, value, type });
const held = (/** @type {string} */ date, /** @type {string} */ value, memberName = NOBODY, id = `r${date}`) => ({ id, memberName, date, value, type: 'shift' });

describe('what is worked either side of the save', () => {
    test('the save first, then the records, then the roster; another member\'s record never', () => {
        const mine = [held('2026-06-15', '09:00-17:00', 'G. Miller')];
        assert.equal(works('G. Miller', '2026-06-15', mine, [shift('2026-06-15', '07:00-15:00')]), '07:00-15:00');
        assert.equal(works('G. Miller', '2026-06-15', mine), '09:00-17:00');
        assert.equal(works(FIXED, '2026-06-15', mine), '12:00-19:00', 'a Monday on this line');
        assert.equal(works(FIXED, '2026-06-14', mine), 'RD', '…and its Sunday');
        assert.equal(works('Imaginary Person', '2026-06-15', mine), 'RD');
    });

    test('a record this save REMOVES is gone after it, and was there before it', () => {
        const overrides = [held('2026-06-15', '20:00-04:00', FIXED, 'del-me')];
        assert.equal(works(FIXED, '2026-06-15', overrides, [], ['del-me']), '12:00-19:00');
        assert.equal(works(FIXED, '2026-06-15', overrides, [], ['other-id']), '20:00-04:00');
        assert.equal(shiftsAround({ memberName: FIXED, toSave: [], removed: ['del-me'], overrides }).before('2026-06-15'), '20:00-04:00');
    });

    // 27 Dec 2026: an old Other day on Boxing Day refused the turn next to it, and old leave on a Sunday hid the turn worked there.
    test('a record the Calendar does not draw is not what the day holds', () => {
        const memberName = 'S. Siexample', member = teamMembers.find(m => m.name === memberName), baseOf = (/** @type {Date} */ d) => getBaseShift(member, d);
        const other = { memberName, type: 'other', value: 'TRG 14:00-22:00' };
        const overrides = [{ ...other, id: 'o1', date: '2026-12-26' }, { ...other, id: 'o2', date: '2026-12-22' }];
        assert.equal(works(memberName, '2026-12-26', overrides), 'RD');
        assert.equal(works(memberName, '2026-12-22', overrides), 'TRG 14:00-22:00', 'CONTROL: the same record where it shows');
        const sunday = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => new Date(2026, 5, 7 + 7 * i)).find(d => baseOf(d).includes(':'));
        assert.ok(sunday, 'premise: the main line works a Sunday');
        assert.equal(works(memberName, formatISO(sunday), [{ id: 'l1', memberName, date: formatISO(sunday), type: 'annual_leave', value: 'AL' }]), baseOf(sunday));
    });
});

describe('the shift rules, asked of the save and the records round it', () => {
    test('untimed Training is measured by the shift rostered that day', () => {
        const training = { ...held('2026-06-15', 'TRG', FIXED), type: 'other' };   // over 12:00 to 19:00
        assert.deepEqual(plan([shift('2026-06-16', '05:00-13:00')], { memberName: FIXED, overrides: [training] }).rules.broken, ['rest']);
    });

    test('nothing refused: fixed kinds, untimed or sound Other days, Spare, 8 hours, exactly 12, overnight', () => {
        for (const [value, type] of [['AL', 'annual_leave'], ['RD', 'correction'], ['SICK', 'sick'], ['TRG', 'other'], ['IND RDW', 'other'], ['ASSESS', 'other'],
            ['TRG 08:00-16:00', 'other'], ['SPARE', 'shift'], ['07:00-15:00', 'shift'], ['07:00-19:00', 'shift'], ['22:00-06:00', 'shift']])
            assert.deepEqual(plan([shift('2026-06-15', value, type)]).rules, { errors: [], failedDates: [], broken: [] }, `${type} ${value}`);
        assert.deepEqual(plan([]).rules, { errors: [], failedDates: [], broken: [] });
    });

    test('over 12 hours is one refusal: a shift, an RDW, and a timed Other day', () => {
        for (const [value, type] of [['07:00-20:00', 'shift'], ['07:00-20:00', 'rdw'], ['TRG RDW 06:00-19:00', 'other']]) {
            const { rules, stops } = plan([shift('2026-06-15', value, type)]);
            assert.deepEqual(rules.errors, ['15 June 2026: shift is 13 hours long — the longest allowed is 12 hours'], `${type} ${value}`);
            assert.deepEqual([...stops], [['2026-06-15', 'shift is 13 hours long — the longest allowed is 12 hours']], 'and the day stops the save, without its date');
        }
    });

    test('too little rest after a day already saved; enough of it says nothing', () => {
        const toSave = [shift('2026-06-15', '07:00-15:00')];
        assert.deepEqual(plan(toSave, { overrides: [held('2026-06-14', '14:00-22:00')] }).rules.errors,
            ['15 June 2026: only 9 hours’ rest after the 14 June 2026 shift — there must be at least 12 hours’ rest']);
        assert.deepEqual(plan(toSave, { overrides: [held('2026-06-14', '05:00-14:00')] }).rules.errors, []);
        assert.deepEqual(plan(toSave, { overrides: [held('2026-06-14', '14:00-22:00')], removed: ['r2026-06-14'] }).rules.errors, [], 'or that day goes in the same save');
    });

    test('one short rest between two days of the save is ONE sentence, and each day\'s own line says its side of it', () => {
        const { rules, stops } = plan([shift('2026-06-15', '14:00-22:00'), shift('2026-06-16', '07:00-15:00')]);
        assert.deepEqual(rules, { broken: ['rest'], failedDates: ['2026-06-15', '2026-06-16'],
            errors: ['15 June 2026: only 9 hours’ rest before the 16 June 2026 shift — there must be at least 12 hours’ rest'] });
        assert.deepEqual([...stops], [['2026-06-15', 'only 9 hours’ rest before the 16 June 2026 shift — there must be at least 12 hours’ rest'],
            ['2026-06-16', 'only 9 hours’ rest after the 15 June 2026 shift — there must be at least 12 hours’ rest']]);
    });

    test('a 14th day in a row, read from the records; one of them removed in the same save ends the run', () => {
        const days = Array.from({ length: 13 }, (_, i) => held(`2026-06-${String(i + 1).padStart(2, '0')}`, '14:00-22:00', NOBODY, `r${i + 1}`));
        const overrides = [...days, held('2026-06-15', '14:00-22:00', 'G. Miller')], toSave = [shift('2026-06-14', '14:00-22:00', 'rdw')];
        const { rules, stops } = plan(toSave, { overrides });
        assert.deepEqual(rules.broken, ['run']);
        assert.match(rules.errors[0], /: 14 days at work in a row — the most allowed is 13$/);
        assert.deepEqual([...stops], [['2026-06-14', '14 days at work in a row — the most allowed is 13']]);
        assert.deepEqual(plan(toSave, { overrides, removed: ['r7'] }).rules.errors, []);
        // A day the records already hold at work adds none: its time may be put right inside a run that long.
        assert.deepEqual(plan([shift('2026-06-07', '14:00-21:30')], { overrides: [...days, held('2026-06-14', '14:00-22:00')] }).rules.errors, []);
        assert.deepEqual(plan([shift('2026-06-14', '07:00-15:00', 'rdw')], { overrides: days }).rules.broken, ['rest', 'run']);
    });
});

describe('which days stop the save, and which Save asks about', () => {
    const SHORT = { overrides: [held('2026-06-14', '14:00-22:00')] }, LATE = [shift('2026-06-15', '07:00-15:00')];
    test('the one who may save past a broken rule is ASKED about the day; for anybody else it stops the save', () => {
        const mine = plan(LATE, { ...SHORT, mayOverride: true }), theirs = plan(LATE, SHORT);
        assert.deepEqual([[...mine.asks.keys()], [...mine.stops.keys()]], [['2026-06-15'], []]);
        assert.deepEqual([[...theirs.asks.keys()], [...theirs.stops.keys()]], [[], ['2026-06-15']]);
        assert.deepEqual([mine.theAdminMay, theirs.theAdminMay], [false, true], 'and everybody else can be told who may');
    });
    test('…but never past a shift too long by the clock, which holds the rest of the save back with it', () => {
        const { asks, stops } = plan([...LATE, shift('2026-06-20', '06:00-19:00')], { ...SHORT, mayOverride: true });
        assert.deepEqual([[...asks.keys()], [...stops.keys()].sort()], [[], ['2026-06-15', '2026-06-20']]);
    });
    test('the admin is named only when a rule they may override is ALL that stops it', () => {
        const more = [{ refused: [{ date: '2026-06-18', why: 'fill in the start and end time', unfinished: true }] }, { refused: [{ date: '2026-06-20', why: 'a rest day', waits: true }] }];
        for (const o of more) assert.equal(plan(LATE, { ...SHORT, ...o }).theAdminMay, false);
        assert.equal(plan([...LATE, shift('2026-06-20', '06:00-19:00')], SHORT).theAdminMay, false, 'a shift too long is nobody\'s to override');
        assert.equal(plan([shift('2026-06-15', '12:00-20:00')], SHORT).theAdminMay, false, 'and nothing stops this one');
        const early = plan([shift('2026-06-16', '07:00-15:00')], { memberName: 'N. Newexample', overrides: [held('2026-06-15', '14:00-22:00', 'N. Newexample')] });
        assert.deepEqual([early.rules.broken, early.theAdminMay], [['rest'], false], 'nor is a day before they started, short of rest or not');
    });

    test('a day before the start date, or an absence on Christmas Day, stops it and says so of whose it is', () => {
        const early = [shift('2026-06-16', '12:00-19:00'), shift('2026-06-17', '12:00-19:00')];
        const { days, stops } = plan(early, { memberName: 'N. Newexample', whose: 'your' });
        assert.deepEqual(days.failedDates, ['2026-06-16']);
        assert.deepEqual([...stops], [['2026-06-16', 'before your start date, so a change here would never show on the Calendar']]);
        const both = plan([shift('2026-06-16', '07:00-15:00')], { memberName: 'N. Newexample', overrides: [held('2026-06-15', '14:00-22:00', 'N. Newexample')] });
        assert.deepEqual([both.rules.broken, both.stops.get('2026-06-16')], [['rest'], 'before their start date, so a change here would never show on the Calendar'],
            'broken twice over, it says what Save says first');
        assert.deepEqual([...plan([shift('2026-12-25', 'SICK', 'sick')], { memberName: FIXED }).stops], [['2026-12-25', 'an absence cannot be recorded on Christmas Day']]);
    });

    test('a row not finished yet stops it, and is told apart from one that cannot be', () => {
        const { stops, unfinished } = plan([], { refused: [{ date: '2026-06-15', why: 'enter a start time', unfinished: true }, { date: '2026-06-21', why: 'not on a Sunday' }] });
        assert.deepEqual([[...stops], unfinished], [[['2026-06-15', 'enter a start time'], ['2026-06-21', 'not on a Sunday']], ['2026-06-15']]);
    });
});

// SAVE READS ONE HALF OF THE PLAN (`days`, `rules`, `leave`, `changed`) AND THE LINE BESIDE IT THE OTHER (`stops`, `asks`, `waiting`, `changed`), so that the two
// cannot disagree rests on both being worked out alike. A pretend plan in Save's own test cannot see it (2 Jan 2027).
test('over 600 invented weeks, something stops the line exactly where something stops Save, and it asks exactly where Save will', () => {
    let n = 7; const rnd = () => (n = (n * 48271) % 2147483647) / 2147483647, pick = (/** @type {any[]} */ a) => a[Math.floor(rnd() * a.length)], some = (/** @type {number} */ p) => rnd() < p;
    const KINDS = [['shift', '06:00-14:00'], ['shift', '14:00-22:00'], ['rdw', '22:00-06:00'], ['shift', '05:00-19:00'], ['annual_leave', 'AL'], ['sick', 'SICK'], ['correction', 'RD'], ['spare_shift', 'SPARE'], ['other', 'TRG'], ['other', 'UNION 09:00-17:00']];
    const seen = { stopped: 0, asked: 0, free: 0 };
    for (let w = 0; w < 600; w++) {
        const memberName = pick([FIXED, 'S. Siexample', 'N. Newexample', 'Y. Year3']), sunday = pick(['2026-06-14', '2026-06-21', '2026-12-20', '2026-12-27']), mayOverride = some(.5);
        const week = Array.from({ length: 9 }, (_, i) => formatISO(new Date(parseISODate(sunday).getTime() + (i - 1) * 864e5 + 36e5 * 3)));
        const overrides = week.filter(() => some(.4)).map(date => { const [type, value] = pick(KINDS); return { id: some(.7) ? manualOverrideId(memberName, date) : `i${date}`, memberName, date, type, value, source: 'manual' }; });
        const was = winnersByDate(overrides, memberName), drawn = new Map(week.slice(1, 8).map(d => [d, some(.9) ? was.get(d) ?? null : null])), swapAnswers = new Map();
        const asked = week.slice(1, 8).filter(() => some(.4)).map(date => { const [type, value] = pick(KINDS); if (type === 'annual_leave' && some(.4)) swapAnswers.set(date, true); return { ...shift(date, value, type), swapped: swapAnswers.has(date) }; });
        const got = plan(asked, { memberName, overrides, drawn, mayOverride, swapAnswers });
        const mayPast = mayOverride && canOverride(got.rules.broken);
        const save = !!(got.changed.length || got.days.errors.length || got.leave.unanswered.length || (got.rules.errors.length && !mayPast));
        assert.equal(!!(got.stops.size || got.waiting.length || got.changed.length), save, `week ${w}: ${JSON.stringify({ memberName, asked, overrides })}`);
        if (!save) assert.equal(got.asks.size > 0, got.rules.errors.length > 0, `week ${w}, asked`);   // a day stopped for something else is not one it asks about
        seen[save ? 'stopped' : got.asks.size ? 'asked' : 'free']++;
    }
    assert.ok(Math.min(...Object.values(seen)) > 20, `premise: each kind of week came up: ${JSON.stringify(seen)}`);
});

describe('the leave in it', () => {
    const SATURDAY = '2026-06-20', leave = { date: SATURDAY, type: 'annual_leave', value: 'AL', memberName: FIXED };
    test('premise: a Saturday this line rests on', () => assert.equal(getBaseShift(teamMembers.find(m => m.name === FIXED), parseISODate(SATURDAY)), 'RD'));

    test('a day waiting for “Use a leave day” is named once, whether its row says so or only the plan knows', () => {
        assert.deepEqual(plan([], { memberName: FIXED, refused: [{ date: SATURDAY, why: 'a rest day', waits: true }] }).waiting, [SATURDAY]);
        const stale = plan([leave], { memberName: FIXED });   // drawn before the record that settled it went
        assert.deepEqual([stale.waiting, [...stale.stops]], [[SATURDAY], []]);
        assert.deepEqual(plan([{ ...leave, swapped: true }], { memberName: FIXED, swapAnswers: new Map([[SATURDAY, true]]) }).waiting, []);
    });

    // THE FAULT THIS MODULE WAS WRITTEN FOR (1 Jan 2027): leave ALREADY SAVED on a rest day asks nothing of a save that leaves it alone.
    test('leave already saved on a rest day is not waiting for anything when another day is changed', () => {
        const got = plan([shift('2026-06-16', '12:00-20:00')], { memberName: FIXED, overrides: [{ ...leave, id: 'old' }] });
        assert.deepEqual([got.waiting, [...got.stops], got.changed, got.leave.toSave.length], [[], [], [], 1]);
    });

    test('what it does to each year\'s leave is said only of a save that will go ahead', () => {
        const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
        const who = teamMembers.find(m => m.name.startsWith('Y. Year') && days.every(d => getBaseShift(m, parseISODate(d)) === 'SPARE')) ?? assert.fail('premise: a Spare week over New Year');
        const overrides = days.map(d => ({ id: d, memberName: who.name, date: d, type: 'annual_leave', value: 'AL' }));
        const taken = (/** @type {any[]} */ toSave = []) => plan(toSave, { memberName: who.name, overrides, removed: days.slice(0, 4) }).years;
        assert.equal(taken(), '4 days back to 2026, 2 days from 2027');
        assert.equal(taken([shift('2027-01-01', '01:00-23:00')]), '', 'refused for its length, so nothing is written');
        const since = plan([], { memberName: who.name, overrides, removed: days.slice(0, 4), drawn: new Map([[days[0], { ...overrides[0], value: 'x' }]]) });
        assert.deepEqual([since.changed, since.years], [[days[0]], ''], 'changed by a colleague since');
        const waits = plan([], { memberName: who.name, overrides, removed: days.slice(0, 4), refused: [{ date: days[5], why: 'x', waits: true }] });
        assert.deepEqual([waits.waiting, waits.years], [[days[5]], ''], 'waiting for “Use a leave day”');
    });

    // 2 Jan 2027: "All staff" had already read a colleague's leave, and the line went on promising a change that Save refused. Asked too roughly, it refused
    // what Save takes: a removal of a record somebody else had deleted, and a day a roster upload has reached since.
    test('a day is changed since it was drawn exactly where the commit would refuse it, on what the page holds now', () => {
        const DAY = '2026-06-16', XMAS = '2026-12-25', hand = { ...held(DAY, '07:00-15:00'), id: manualOverrideId(NOBODY, DAY) }, theirs = { ...hand, value: '09:00-17:00' };
        const upload = { ...held(DAY, '12:00-20:00'), id: 'u1', source: 'roster_import' };
        const write = (/** @type {any[]} */ now, /** @type {[string, any][]} */ drawn, saves = [shift(DAY, '10:00-18:00')]) => plan(saves, { overrides: now, drawn: new Map(drawn) }).changed;
        const remove = (/** @type {any[]} */ now, /** @type {[string, any][]} */ drawn, id = hand.id) => plan([], { overrides: now, drawn: new Map(drawn), removed: [id] }).changed;
        assert.deepEqual([write([theirs], [[DAY, hand]]), remove([theirs], [[DAY, hand]])], [[DAY], [DAY]], 'changed by a colleague');
        assert.deepEqual([write([], [[DAY, hand]]), remove([], [[DAY, hand]])], [[DAY], []], 'deleted by one: what a removal asked for has happened');
        assert.deepEqual(remove([upload], [[DAY, hand]]), [], '…and an upload under it is no change to it');
        assert.deepEqual([write([theirs], [[DAY, null]]), write([hand, upload], [[DAY, upload]])], [[DAY], [DAY]], 'recorded by hand where the row showed none, or an upload');
        assert.deepEqual(write([upload], [[DAY, null]]), [], 'an upload read since is saved over, as an unread one is');
        assert.deepEqual([write([{ ...hand }], [[DAY, hand]]), remove([{ ...hand }], [[DAY, hand]])], [[], []], 'read again, and the same');
        assert.deepEqual([write([], [[DAY, null]]), write([theirs], []), remove([theirs], [[DAY, hand], ['2026-06-17', null]], 'another')], [[], [], []], 'no record, not on screen, not touched');
        const christmas = { ...held(XMAS, 'RD', FIXED), type: 'correction', id: manualOverrideId(FIXED, XMAS) };
        const left = plan([shift(XMAS, 'AL', 'annual_leave')], { memberName: FIXED, overrides: [christmas], drawn: new Map([[XMAS, null]]) });
        assert.deepEqual([left.leave.skipped, left.changed], [[XMAS], []], 'a day left alone is not written');
    });
    test('a rule the master admin may override is not theirs to save while another day has changed', () => {
        const overrides = [held('2026-06-15', '14:00-22:00'), { ...held('2026-06-18', '09:00-17:00'), id: manualOverrideId(NOBODY, '2026-06-18') }];
        const early = [shift('2026-06-16', '06:00-14:00'), shift('2026-06-18', '10:00-18:00')];
        const ask = (/** @type {any} */ was) => plan(early, { overrides, drawn: new Map([['2026-06-18', was]]) });
        assert.deepEqual([ask(overrides[1]).theAdminMay, ask(null).theAdminMay], [true, false]);
    });

    test('answered, and a shift recorded there since: changed under the answer', () =>
        assert.deepEqual(plan([{ ...leave, swapped: true }], { memberName: FIXED, swapAnswers: new Map([[SATURDAY, true]]),
            overrides: [{ ...held(SATURDAY, '07:00-15:00', FIXED), source: 'roster_import' }] }).changed, [SATURDAY]));

    test('a year over its allowance is worked out only when the clerks\' figures are given, from every record held', () => {
        const all = Array.from({ length: 32 }, (_, i) => new Date(2026, 0, 5 + i * 7)).map(d => ({ id: formatISO(d), memberName: FIXED, date: formatISO(d), type: 'annual_leave', value: 'AL' }));
        const one = [{ ...leave, date: '2026-12-30' }], figures = { figuresUnchecked: false, figuresLastChecked: false };
        assert.equal('overage' in plan(one, { memberName: FIXED, overrides: all }).leave, false);
        assert.ok(plan(one, { memberName: FIXED, overrides: all, figures }).leave.overage, 'a 33rd day of 32');
        assert.equal(plan(one, { memberName: FIXED, overrides: all.slice(1), figures }).leave.overage, null, 'the 32nd is theirs');
        assert.equal(plan(one, { memberName: FIXED, overrides: all, removed: [all[0].id], figures }).leave.overage, null, 'and one given back in the same save');
    });
});

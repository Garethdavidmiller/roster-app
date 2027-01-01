// @ts-check
// @lane hygiene
/**
 * admin-day-change.test.mjs — Change a Shift's before → after for a staged day (admin-day-change.js, owner,
 * 27 Nov 2026). The page path, preview and receipt together, is e2e/admin-saves.spec.js.
 * Run: node scripts/run-tests.mjs test/admin-day-change.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stagedDayChanges, nowShows, shownValue, gridPreviewHtml, stagedCountWords } from '../admin-day-change.js';
import { dayWords, hiddenAbsenceWords } from '../admin-save-receipt.js';

/** A week grid holding the rows given, as the editor stamps them. @param {Record<string, Record<string, string>>} rows */
const grid = (rows) => ({
    querySelector: (/** @type {string} */ sel) => {
        const date = /data-date="([^"]+)"/.exec(sel)?.[1] ?? '';
        return rows[date] ? { dataset: rows[date] } : null;
    },
});

test('a staged day says what it shows now and what it becomes, as the Calendar would draw both', () => {
    const g = grid({ '2026-12-01': { nowShows: '06:20-14:20', baseShift: '06:20-14:20', xmasDue: '' },
                     '2026-12-02': { nowShows: 'RD', baseShift: 'RD', xmasDue: '' } });
    const changes = stagedDayChanges(/** @type {any} */ (g), [
        { date: '2026-12-01', type: 'shift', value: '14:30-22:30' },
        { date: '2026-12-02', type: 'annual_leave', value: 'AL' },
    ]);
    assert.equal(changes.get('2026-12-01'), '06:20–14:20 → 14:30–22:30');
    assert.equal(changes.get('2026-12-02'), 'Rest day → Annual Leave');
});

test('a change that leaves the day looking the same, or a row the grid did not draw, has no line', () => {
    const g = grid({ '2026-12-01': { nowShows: '06:20-14:20', baseShift: '06:20-14:20', xmasDue: '' } });
    const changes = stagedDayChanges(/** @type {any} */ (g), [
        { date: '2026-12-01', type: 'shift', value: '06:20-14:20' },
        { date: '2026-12-09', type: 'shift', value: '06:20-14:20' },
    ]);
    assert.equal(changes.size, 0);
});

// ── A DAY WITH HOURS SAYS THEM ───────────────────────────────────────────────────────────────────
// Rest Day Working resolves to the bare 'RDW' with its hours in `rdwTime`, so a line read off `.shift` alone said
// "Rest day → RDW" where the Calendar draws the hours. Both halves keep them: the row's stamp and the staged change.
test('Rest Day Working says its hours, before and after', () => {
    const g = grid({ '2026-12-02': { nowShows: nowShows(null, 'RD', '2026-12-02', false), baseShift: 'RD', xmasDue: '' },
                     '2026-12-03': { nowShows: nowShows({ type: 'rdw', value: '13:30-21:00' }, 'RD', '2026-12-03', false),
                                     baseShift: 'RD', xmasDue: '' } });
    const changes = stagedDayChanges(/** @type {any} */ (g), [
        { date: '2026-12-02', type: 'rdw', value: '09:00-17:00' },
        { date: '2026-12-03', type: 'annual_leave', value: 'AL' },
    ], new Map());
    assert.equal(changes.get('2026-12-02'), 'Rest day → RDW 09:00–17:00');
    assert.equal(changes.get('2026-12-03'), 'RDW 13:30–21:00 → Annual Leave');
});

test('a timed shift on a Sunday is drawn as RDW with its hours, and says so', () => {
    // 6 Dec 2026 is a Sunday: the Calendar draws an old timed `shift` there as Rest Day Working.
    assert.equal(dayWords(nowShows({ type: 'shift', value: '09:00-17:00' }, 'RD', '2026-12-06', false)), 'RDW 09:00–17:00');
});

test('an Other day with no hours of its own says what the Calendar puts beneath its badge', () => {
    // On a worked day the slot is the base shift's time; on a rest day it is RDW; a Meeting shows no base time.
    assert.equal(dayWords(nowShows({ type: 'other', value: 'TRG' }, '06:20-14:20', '2026-12-01', false)), 'Training 06:20–14:20');
    assert.equal(dayWords(nowShows({ type: 'other', value: 'TRG' }, 'RD', '2026-12-02', false)), 'Training RDW');
    assert.equal(dayWords(nowShows({ type: 'other', value: 'TRG RDW' }, 'RD', '2026-12-02', false)), 'Training RDW');
    assert.equal(dayWords(nowShows({ type: 'other', value: 'MEET' }, '06:20-14:20', '2026-12-01', false)), 'Meeting');
    assert.equal(dayWords(nowShows({ type: 'other', value: 'TRG 09:00-17:00' }, '06:20-14:20', '2026-12-01', false)),
        'Training 09:00–17:00');
    assert.equal(shownValue({ shift: '06:20-14:20', rdwTime: '' }), '06:20-14:20');
});

// ── AN ABSENCE OVER A SWAPPED-IN DAY IS DRAWN ABSENT ───────────────────────────────────────────
// The save writes the `replacedType` it carries from the record it replaces, and the Calendar shows an absence on a
// rest day only with a contracted one. The line resolves the record the save WRITES, so it says what will be drawn.
test('an absence over a swapped-in shift, an Other day or a Spare turn on a rest day says Absent', () => {
    const under = new Map([
        ['2026-12-02', { id: 'a', type: 'shift', value: '06:20-14:20' }],
        ['2026-12-03', { id: 'b', type: 'other', value: 'TRG RDW' }],
        ['2026-12-04', { id: 'c', type: 'spare_shift', value: 'SPARE' }],
    ]);
    /** @type {Record<string, Record<string, string>>} */ const rows = {};
    for (const [date, rec] of under) rows[date] = { nowShows: nowShows(rec, 'RD', date, false), baseShift: 'RD', xmasDue: '' };
    rows['2026-12-05'] = { nowShows: nowShows(null, 'RD', '2026-12-05', false), baseShift: 'RD', xmasDue: '' };
    const changes = stagedDayChanges(/** @type {any} */ (grid(rows)),
        ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map(date => ({ date, type: 'sick', value: 'SICK' })), under);
    assert.equal(changes.get('2026-12-02'), '06:20–14:20 → Absent');
    assert.equal(changes.get('2026-12-03'), 'Training RDW → Absent');
    assert.equal(changes.get('2026-12-04'), 'Spare → Absent');
    // A plain rest day: the absence is written and hidden there, so the line says what the Calendar shows.
    assert.equal(changes.get('2026-12-05'), 'Rest day; the absence is saved, but the Calendar doesn’t show an absence on a rest day');
});

// ── AN ABSENCE THE CALENDAR HIDES IS NEVER SAID AS "ABSENT" ───────────────────────────────────────
// The record is written, so the receipt names the day; with no line here it fell back to "Absent" over a day the
// Calendar goes on drawing as a rest day. An absence over a rest day's RDW (not contracted) is hidden too.
test('an absence on a rest day with nothing contracted under it says what the Calendar shows, before and after', () => {
    const under = new Map([['2026-12-03', { id: 'r', type: 'rdw', value: '13:30-21:00' }]]);
    const rows = {
        '2026-12-02': { nowShows: nowShows(null, 'RD', '2026-12-02', false), baseShift: 'RD', xmasDue: '' },
        '2026-12-03': { nowShows: nowShows(under.get('2026-12-03'), 'RD', '2026-12-03', false), baseShift: 'RD', xmasDue: '' },
        '2026-12-01': { nowShows: '06:20-14:20', baseShift: '06:20-14:20', xmasDue: '' },
    };
    const changes = stagedDayChanges(/** @type {any} */ (grid(rows)),
        ['2026-12-01', '2026-12-02', '2026-12-03'].map(date => ({ date, type: 'sick', value: 'SICK' })), under);
    assert.equal(changes.get('2026-12-01'), '06:20–14:20 → Absent', 'a worked day shows its absence');
    assert.match(changes.get('2026-12-02') ?? '', /^Rest day; the absence is saved, but the Calendar doesn’t show/);
    assert.match(changes.get('2026-12-03') ?? '', /^RDW 13:30–21:00 → Rest day; the absence is saved/);
});

// ── THE PREVIEW IS THE SAVE'S OWN PLAN ───────────────────────────────────────────────────────────
// Leave on a rest day is written only once the row's warning is ACCEPTED (owner, 30 Nov 2026), and then it
// uses a leave day. The preview asks the same collector and planner the save does, so an accepted day is the
// change it makes, and an unaccepted one — which the save refuses — says what it is waiting for, in the refusal's words.
test('the preview says an accepted rest day becomes leave, and what an unaccepted one waits for, as the save does', async () => {
    const { previewChanges } = await import('../admin-day-change.js');
    const { teamMembers, getBaseShift } = await import('../roster-data.js');
    const { parseISODate } = await import('../date-format.js');
    const member = /** @type {any} */ ({ name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 });   // invented, the Mon–Fri line
    const iso = '2026-12-05';   // a Saturday, a rest day on this line (checked below)
    assert.equal(getBaseShift(member, parseISODate(iso)), 'RD', 'premise: a rest day');
    teamMembers.push(member);
    try {
        /** A staged AL row as the grid stamps it: warned about, and `swap` 'yes' once "Use a leave day" is pressed. */
        const row = (/** @type {string|undefined} */ swap) => /** @type {any} */ ({
            dataset: { date: iso, type: 'annual_leave', baseIsRd: '1', alSwapAsk: '1', ...(swap ? { alSwap: swap } : {}), nowShows: 'RD', baseShift: 'RD', xmasDue: '' },
            querySelector: () => null, querySelectorAll: () => [], classList: { contains: () => false },
        });
        const g = { querySelector: () => ({ dataset: { nowShows: 'RD', baseShift: 'RD', xmasDue: '' } }), querySelectorAll: () => [] };
        const accepted = previewChanges([row('yes')], member.name, /** @type {any} */ (g), new Map());
        assert.equal(accepted.changes.get(iso), 'Rest day → Annual Leave', 'accepted, the leave is written: the line is the change it makes');
        assert.deepEqual(accepted.leftAlone, []);
        const open = previewChanges([row(undefined)], member.name, /** @type {any} */ (g), new Map());
        const waiting = 'A rest day — select “Use a leave day” to record leave on it';
        assert.equal(open.changes.get(iso), waiting, 'unaccepted, the save refuses the day: the preview says what it waits for');
        assert.deepEqual(open.leftAlone, [], 'never called left alone: it is refused, and named, at Save');
        assert.deepEqual(open.waiting, [iso], 'and named as waiting, so the count beside Save leaves it out');
        assert.deepEqual(accepted.waiting, [], 'accepted, it is written: not waiting');
        // The retired "no" is not an answer: it is refused like an unaccepted warning, never "left alone".
        const old = previewChanges([row('no')], member.name, /** @type {any} */ (g), new Map());
        assert.equal(old.changes.get(iso), waiting);
        assert.deepEqual(old.leftAlone, []);
        // CHANGED UNDER THE ANSWER (follow-up to the whole-app check, 19 Dec 2026): accepted, and then a read lands a
        // record that settles the day — an imported shift. Save refuses the day (`changedUnder`, admin-al-week-save.js),
        // so the preview may not promise "Rest day → Annual Leave", nor count it as a day the save writes.
        const imported = { id: 'imp', memberName: member.name, date: iso, type: 'shift', value: '07:00-15:00', source: 'roster_import' };
        const changed = previewChanges([row('yes')], member.name, /** @type {any} */ (g), new Map([[iso, imported]]));
        assert.notEqual(changed.changes.get(iso), 'Rest day → Annual Leave', 'the save refuses this day: no promise of leave');
        assert.match(changed.changes.get(iso) ?? '', /^Changed since the page loaded/);
        assert.deepEqual(changed.leftAlone, [iso], 'staged and not written: the count beside Save leaves it out');
        assert.match(gridPreviewHtml({ saveCount: 1, delCount: 0, memberName: member.name, changes: changed.changes,
            leftAlone: changed.leftAlone.length }).html, /^<span aria-hidden="true">🗓️<\/span> <div>Nothing will be recorded/);
    } finally { teamMembers.splice(teamMembers.indexOf(member), 1); }
    // THE COUNT IS THE PLAN'S: a day the plan leaves alone (Christmas Day or Boxing Day, now) means nothing will be
    // recorded — the receipt's "Nothing to record", said before Save. Read off the staged rows it said "You're about to change 1 day".
    const free = new Map([['2026-12-25', 'Christmas Day, never counted: nothing to record']]);
    const { html } = gridPreviewHtml({ saveCount: 1, delCount: 0, memberName: 'F. Fixture', changes: free, leftAlone: 1 });
    assert.match(html, /Nothing will be recorded for <strong>F\. Fixture<\/strong>:<ul/);
    assert.doesNotMatch(html, /about to change/);
    assert.match(gridPreviewHtml({ saveCount: 2, delCount: 0, memberName: 'F. Fixture', changes: free, leftAlone: 1 }).html,
        /You’re about to change <strong>1 day<\/strong> for/);
    assert.match(gridPreviewHtml({ saveCount: 1, delCount: 1, memberName: 'F. Fixture', changes: free, leftAlone: 1 }).html,
        /You’re about to remove <strong>1 change<\/strong> for/);
});

// A DAY'S DATE AND ITS HOURS ARE EACH ONE PIECE ON A LINE (polish, 29 Nov 2026): at 320px the preview read
// "28 November 2026: RDW 13:30–" / "21:00 → Rest day".
test('the preview keeps each day\'s date and pair of times whole, and says the same words', () => {
    const { html } = gridPreviewHtml({ saveCount: 1, delCount: 0, memberName: 'Q. Example',
        changes: new Map([['2026-11-28', 'RDW 13:30–21:00 → Rest day']]) });
    assert.match(html, /<li><span class="keep-whole">28 November 2026<\/span>: RDW <span class="keep-whole">13:30–21:00<\/span> →\u00a0Rest day<\/li>/, 'the arrow stays with what it points to');
});

test('the preview lists its days in date order, whatever order they were staged in, and a name is text', () => {
    const { html } = gridPreviewHtml({ saveCount: 2, delCount: 0, memberName: 'A <b>B</b>',
        changes: new Map([['2026-12-03', 'later'], ['2026-12-01', 'earlier']]) });
    assert.ok(html.indexOf('earlier') < html.indexOf('later'), html);
    assert.match(html, /for <strong>A &lt;b&gt;B&lt;\/b&gt;<\/strong>/);
});

test('leave staged on Christmas Day is left alone, and the preview says so instead of promising it', async () => {
    const { previewChanges } = await import('../admin-day-change.js');
    const { teamMembers } = await import('../roster-data.js');
    const member = /** @type {any} */ ({ name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 });   // due at work: a Friday
    teamMembers.push(member);
    try {
        const dataset = { date: '2026-12-25', type: 'annual_leave', nowShows: 'AL', baseShift: 'RD', xmasDue: '1' };
        const row = /** @type {any} */ ({ dataset, querySelector: () => null, querySelectorAll: () => [], classList: { contains: () => false } });
        const got = previewChanges([row], member.name, /** @type {any} */ ({ querySelector: () => row, querySelectorAll: () => [] }), new Map());
        assert.deepEqual([[...got.changes], got.leftAlone, got.waiting],
            [[['2026-12-25', 'Christmas Day, never counted: nothing to record']], ['2026-12-25'], []]);
        // An absence there is refused by Save (`checkDayRules`), and was promised beside it: "You’re about to change 1 day … the absence is saved".
        Object.assign(dataset, { type: 'sick' });
        const absent = previewChanges([row], member.name, /** @type {any} */ ({ querySelector: () => row, querySelectorAll: () => [] }), new Map());
        assert.deepEqual([[...absent.changes], absent.leftAlone], [[['2026-12-25', 'An absence cannot be recorded on Christmas Day']], ['2026-12-25']]);
        // Said of whose it is, as Save says it.
        const early = /** @type {any} */ ({ ...member, name: 'S. Startexample', startDate: new Date(2027, 1, 1) });
        teamMembers.push(early);
        const before = (/** @type {'your'|undefined} */ whose) => previewChanges([row], early.name, /** @type {any} */ ({ querySelector: () => row, querySelectorAll: () => [] }), new Map(), whose).changes.get('2026-12-25');
        assert.match(before('your') ?? '', /^Before your start date/);
        assert.match(before(undefined) ?? '', /^Before their start date/);
        teamMembers.splice(teamMembers.indexOf(early), 1);
    } finally { teamMembers.splice(teamMembers.indexOf(member), 1); }
});

// ── CHRISTMAS LEAVE IS NOT A REST DAY ─────────────────────────────────────────────────────────────
// An absence on 25 or 26 December for a member due at work is written and hidden under the Christmas leave the
// Calendar draws there; the line once read "Annual Leave; … doesn't show an absence on a rest day".
test('an absence on Christmas Day or Boxing Day for a member due at work says the Calendar shows Christmas leave', () => {
    const rows = {
        '2026-12-25': { nowShows: nowShows(null, 'RD', '2026-12-25', true), baseShift: 'RD', xmasDue: '1' },
        '2026-12-26': { nowShows: nowShows(null, 'RD', '2026-12-26', true), baseShift: 'RD', xmasDue: '1' },
    };
    assert.equal(rows['2026-12-25'].nowShows, 'AL', 'premise: the Calendar draws Christmas leave there');
    const changes = stagedDayChanges(/** @type {any} */ (grid(rows)),
        ['2026-12-25', '2026-12-26'].map(date => ({ date, type: 'sick', value: 'SICK' })), new Map());
    assert.equal(changes.get('2026-12-25'), 'Christmas Day — the absence is saved, but the Calendar shows Christmas leave here, not an absence');
    assert.equal(changes.get('2026-12-26'), 'Boxing Day — the absence is saved, but the Calendar shows Christmas leave here, not an absence');
    // Not due at work, the day is the closure's rest day, and is said as one.
    assert.equal(hiddenAbsenceWords('RD', 'RD', '2026-12-25'), 'Rest day; the absence is saved, but the Calendar doesn’t show an absence on a rest day');
});

test('what a day shows NOW is what the Calendar draws: a Spare turn saved on Boxing Day is not shown', () => {
    // `nowShows` hands the shared ladder whether the date is Christmas or Boxing Day. Dropped, the "before"
    // half of a staged change named a Spare turn the Calendar never draws.
    const spare = { type: 'spare_shift', value: 'SPARE' };
    assert.equal(nowShows(spare, 'RD', '2026-12-26', false), 'RD', 'Boxing Day: the Spare turn is not drawn');
    assert.equal(nowShows(spare, 'RD', '2026-12-22', false), 'SPARE', 'an ordinary day: it is');
    // …and leave due at Christmas with nothing saved shows as leave, as the Calendar draws it.
    assert.equal(nowShows(null, 'RD', '2026-12-25', true), 'AL');
});

// THE UNSAVED BAR'S COUNT, every form of it (admin-week-editor.test.mjs reads two, through the bar). It counts every staged
// day, and says where fewer will be written, so it never contradicts the preview or a receipt that says "Nothing to record".
test('the Unsaved bar counts what is staged, and says how many of it Save will record', () => {
    const says = (/** @type {any} */ o) => stagedCountWords({ saveCount: 0, delCount: 0, ...o });
    assert.equal(says({ saveCount: 1 }), '1\u00a0day');
    assert.equal(says({ saveCount: 3 }), '3\u00a0days');
    assert.equal(says({ saveCount: 2, delCount: 1 }), '2\u00a0days,\n1\u00a0to\u00a0remove');
    assert.equal(says({ delCount: 2 }), '2\u00a0to\u00a0remove');
    assert.equal(says({ saveCount: 3, leftAlone: 1 }), '3\u00a0days\n(2 to record)');
    assert.equal(says({ saveCount: 1, leftAlone: 1 }), '1\u00a0day\n(nothing to record)');
    assert.equal(says({ saveCount: 2, waiting: 1 }), '2\u00a0days,\n1 to answer');
    assert.equal(says({ saveCount: 1, waiting: 1 }), '1\u00a0day\nneeds an answer');
    assert.equal(says({ saveCount: 3, waiting: 3 }), '3\u00a0days\nneed answers');
    assert.equal(says({ saveCount: 1, waiting: 1, delCount: 1 }), '1\u00a0day\nneeds an answer,\n1\u00a0to\u00a0remove');
    assert.equal(says({}), '');
});

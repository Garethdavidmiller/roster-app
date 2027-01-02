// @lane hygiene
/**
 * al-leave-words.test.mjs — every sentence the Annual Leave sheet card says (al-leave-words.js).
 * Run: node scripts/run-tests.mjs test/al-leave-words.test.mjs   (part of `npm run test:hygiene`)
 *
 * Two kinds of check. The SENTENCES — what each day, figure and chip says, singular and plural. And
 * the BINDING — every code the leave file can carry (al-leave-file.js) and every state and reason the
 * comparison can reach (al-leave-compare.js) has words of its own. That half is the one that matters:
 * a new code with no words falls through to a default ("On the sheet", "not compared"), which reads as
 * an answer and says nothing, and no browser test would notice, because the card still draws.
 *
 * Invented people only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    dayLabel, sheetWords, patternWords, drawnWords, appWords, figuresLine, personNotes,
    chipsFor, totalsEntries, reasonWords, ageWords, CARD_WORDS, checkedWords, overallWords, oldWords,
    unplacedWords, appOnlyWords, moreDaysWords, notComparedWords, beyondHeadWords, REMOVAL_WORDS, REMOVAL_CHECK_ONLY, REPLACED_CHECK_ONLY,
    replacedQuestionWords, keptReplacedWords, shiftQuestionWords, keptShiftWords, ASKED_CHECK_ONLY, SWAP_CHECK_ONLY, NEWER_NOT_ASKED,
    answeredNoWords, removalNote, ROSTER_WEEK_ASKED,
    SAVE_WORDS, questionWords, confirmWords, afterWords, stillDiffersWords, unansweredWords, saveButtonWords, savingWords,
    refusalWords, receiptWords, lastSaveWords, undoConfirmWords, undoneWords, leftFreeWords, absenceQuestionWords, keptAbsenceWords,
    saveReceipt, allowanceSetWords, savedCounts, januaryWords } from '../al-leave-words.js';
import { FOUND_IN, NOT_IMPORTED_REASONS } from '../al-leave-file.js';
import { DAY_STATES, NEEDS_A_LOOK, COUNT_KEYS, REMOVAL_VERDICTS } from '../al-leave-compare.js';
import { entitlementNote, entitlementFor } from '../al-entitlement.js';

/** A person's comparison, the shape al-leave-compare.js returns, with only what the words read. */
function person(over = {}) {
    return {
        name: 'Q. Example', grade: 'CEA',
        sheet: { allowance: 32, carriedForward: 0, used: 20, columnE: 0, remaining: 12, corrected: 12, undated: 0, joinerReduction: 0 },
        app: { entitlement: 32, taken: 18, booked: 2, remaining: 12, note: null },
        allowanceDiffers: false, carried: 0, days: [], appOnly: [], beyond: [], counts: {}, figuresGap: 0, needsALook: false, otherRows: 0,
        ...over,
    };
}
/** What the Calendar draws: the pattern by default. */
const PATTERN = { shift: 'RD', rdwTime: '', fromPattern: true, type: null };
/** A day as the comparison returns it, with only what the words read. */
function day(over = {}) {
    return { state: 'match', date: '2026-03-03', pattern: 'RD', drawn: PATTERN, appYear: null, swapQuestion: false, ...over };
}
/** The count keys that need a look — every key but agreement, Sundays and the explained carry-over. */
// 'spare-week' is explained, like 'carried': past a Spare week's four, by rule (21 Nov 2026).
const LOOK_KEYS = COUNT_KEYS.filter(k => !['match', 'sunday', 'carried', 'spare-week'].includes(k));

test('every date carries its weekday and its year — the sheet runs into the next January', () => {
    assert.equal(dayLabel('2026-02-24'), 'Tue 24 February 2026');
    assert.equal(dayLabel('2027-01-04'), 'Mon 4 January 2027');
});

test('every place a day can be found has words of its own', () => {
    for (const [foundIn, { kinds }] of Object.entries(FOUND_IN)) {
        for (const kind of kinds) {
            const words = sheetWords(foundIn, kind);
            assert.ok(words && words !== 'On the sheet', `${foundIn}/${kind} falls through to the default`);
        }
    }
    // Each says something different: two places sharing a sentence could not be told apart.
    const all = Object.keys(FOUND_IN).map(f => sheetWords(f, 'leave'));
    assert.equal(new Set(all).size, all.length);
    assert.match(sheetWords('grid', 'sunday-counted'), /Sunday — the sheet counts it/);
    assert.match(sheetWords('grid-misspelt', 'leave'), /own total misses it/);
    assert.equal(sheetWords('somewhere-new', 'leave'), 'On the sheet');
});

test('a pattern shift in words', () => {
    assert.equal(patternWords('RD'), 'a rest day');
    assert.equal(patternWords('OFF'), 'a rest day');
    assert.equal(patternWords('SPARE'), 'a Spare day');
    assert.equal(patternWords('06:20-14:20'), '06:20–14:20');
    // An Other day reads as the Calendar's word for it, never as its code (review, 15 Nov 2026).
    assert.equal(patternWords('TRG'), 'Training');
    assert.equal(patternWords('MEET 09:00-12:00'), 'Meeting 09:00–12:00');
    assert.equal(patternWords('IND RDW'), 'Induction (Rest Day Working)');
    assert.equal(drawnWords(day({ pattern: 'TRG' })), 'Training on their pattern');
    assert.equal(patternWords('XYZ'), 'XYZ', 'a value the app cannot read is shown as it is, not guessed');
});

test('what the Calendar draws, in words — the drawn day, never the stored record', () => {
    const drawn = (/** @type {any} */ d, pattern = 'RD') => drawnWords({ pattern, drawn: { rdwTime: '', fromPattern: false, type: 'shift', ...d } });
    // The pattern itself: no record, or one no surface shows (leave on a Sunday, an absence on a rest day).
    assert.equal(drawnWords({ pattern: '07:15-15:45', drawn: { ...PATTERN, shift: '07:15-15:45' } }), '07:15–15:45 on their pattern');
    assert.equal(drawnWords({ pattern: 'RD', drawn: PATTERN }), 'a rest day on their pattern');
    assert.equal(drawn({ shift: 'RD', type: 'correction' }), 'a rest day');
    assert.equal(drawn({ shift: 'SICK', type: 'sick' }), 'an absence');
    assert.equal(drawn({ shift: 'AL', type: 'annual_leave' }), 'annual leave');
    assert.equal(drawn({ shift: 'SPARE', type: 'spare_shift' }), 'a Spare turn');
    assert.equal(drawn({ shift: 'RDW', rdwTime: '06:20-14:20', type: 'rdw' }), 'Rest Day Working (RDW), 06:20–14:20');
    assert.equal(drawn({ shift: 'RDW', rdwTime: '', type: 'rdw' }), 'Rest Day Working (RDW)');
    // An old timed shift on a Sunday is DRAWN as rest day working, so it is called that (review, 14 Nov 2026).
    assert.equal(drawn({ shift: 'RDW', rdwTime: '08:00-16:00', type: 'shift' }), 'Rest Day Working (RDW), 08:00–16:00');
    assert.equal(drawn({ shift: '13:45-21:45', type: 'shift' }), 'a shift, 13:45–21:45');
    assert.match(drawn({ shift: 'TRG', type: 'other' }), /Other day/);
    assert.equal(drawn({ shift: 'SOMETHING', type: 'shift' }), 'a change of shift');
});

test('every state the comparison can reach has a sentence', () => {
    for (const state of DAY_STATES) assert.ok(appWords(day({ state, appYear: 2025 }), 2026).length > 0, `${state} says nothing`);
});

test('the swap question is asked exactly where Admin asks it, and nowhere else', () => {
    // Nothing recorded on a rest day: Admin asks.
    assert.match(appWords(day({ state: 'rest-day', swapQuestion: true }), 2026, true), /Was it a swapped working day\?$/);
    // Leave recorded on a rest day Admin would ask about — and the same leave its record has already
    // settled (over a correction, RDW, an Other day or a Spare turn), where Admin never asks.
    assert.match(appWords(day({ state: 'free-in-app', swapQuestion: true }), 2026, true), /on a rest day on their pattern.*Was it a swapped working day\?$/);
    assert.equal(appWords(day({ state: 'free-in-app', swapQuestion: false, pattern: 'RD' }), 2026), 'In the app, but recorded over a rest day, so it costs nothing there');
    assert.equal(appWords(day({ state: 'free-in-app', swapQuestion: false, pattern: 'OFF' }), 2026), 'In the app, but recorded over a rest day, so it costs nothing there',
        'an OFF day is a rest day too: never "their pattern has a rest day that day"');
    // Over a rest day the PATTERN does not have, it names the pattern's shift, or it reads as a contradiction
    // beside Admin, whose row shows the pattern (owner, 30 Nov 2026).
    assert.equal(appWords(day({ state: 'free-in-app', swapQuestion: false, pattern: '06:20-13:45' }), 2026),
        'In the app, but recorded over a rest day, so it costs nothing there — their pattern has 06:20–13:45 that day');
    for (const state of DAY_STATES.filter(s => !['rest-day', 'free-in-app'].includes(s))) {
        assert.doesNotMatch(appWords(day({ state, appYear: 2025, swapQuestion: false }), 2026, true), /swapped/, state);
    }
});

test('A ROW ASKS ONLY WHERE THE SAVE ASKS (30 Nov 2026): on a check only, or a day removed in the app since, no row ends in a question', () => {
    for (const d of [day({ state: 'rest-day', swapQuestion: true }), day({ state: 'free-in-app', swapQuestion: true }),
        day({ state: 'differs', drawn: { shift: 'SICK', rdwTime: '', fromPattern: false, type: 'sick' }, absenceQuestion: true }),
        day({ state: 'differs', pattern: '06:20-14:20', drawn: { shift: '06:20-14:20', rdwTime: '', fromPattern: false, type: 'shift' }, shiftQuestion: true })]) {
        assert.match(appWords(d, 2026, true), /\?$/, `${d.state}: asked`);
        assert.doesNotMatch(appWords(d, 2026), /\?/, `${d.state}: not asked, no question`);
    }
    assert.equal(appWords(day({ state: 'rest-day', swapQuestion: true }), 2026), 'Not in the app — a rest day on their pattern');
    assert.equal(SWAP_CHECK_ONLY, 'A Save would ask whether this was a swapped working day, but this copy can’t be saved. To book it now, use the Admin page.');
    assert.equal(NEWER_NOT_ASKED, 'Not asked: it was recorded or changed after the clerks saved this copy, so the sheet may not know of it. To change the day, use Change a Shift on the Admin page.');
    assert.equal(SAVE_WORDS.changedSince, 'Changed in the app since this sheet was last saved here, so the Save will not write over it. If it should be leave, use Change a Shift on the Admin page.');
    for (const line of [SWAP_CHECK_ONLY, NEWER_NOT_ASKED, SAVE_WORDS.changedSince]) {
        assert.doesNotMatch(line, /\?|!|'|\bthe admin\b/, line);
        assert.doesNotMatch(line, /\boverride\b|\bsick/i, line);
    }
});

test('DAYS ANSWERED NO, with nothing left to confirm, are named before the Save — and the Save button says there is nothing to save (30 Nov 2026)', () => {
    const [a, b, c, d] = ['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'];
    assert.equal(answeredNoWords({}), '');
    assert.equal(answeredNoWords({ keptAbsence: [a] }), `As answered, nothing will be written for this day: ${dayLabel(a)} stays an absence.`);
    assert.equal(answeredNoWords({ leftFree: [a, b], keptAbsence: [c], keptShift: [d], keptReplaced: ['2026-04-07'] }),
        `As answered, nothing will be written for these days: ${dayLabel(a)}, ${dayLabel(b)} stay rest days; ${dayLabel(c)} stays an absence; `
        + `${dayLabel(d)} stays a shift; the leave on ${dayLabel('2026-04-07')} stays.`);
    assert.equal(answeredNoWords({ keptShift: [a], keptReplaced: [b] }),
        `As answered, nothing will be written for these days: ${dayLabel(a)} stays a shift; the leave on ${dayLabel(b)} stays.`, 'every kind is counted');
    assert.equal(answeredNoWords({ keptReplaced: [b] }), `As answered, nothing will be written for this day: the leave on ${dayLabel(b)} stays.`);
    assert.equal(saveButtonWords({ days: 0, people: 0 }, true), 'Nothing to save: every day asked about is kept as answered');
    assert.equal(saveButtonWords({ days: 0, people: 0 }, false), SAVE_WORDS.confirmFirst);
    assert.equal(saveButtonWords({ days: 2, people: 1 }, true), 'Save 2 days for 1 person', 'a day to save is always said');
    for (const line of [answeredNoWords({ leftFree: [a], keptAbsence: [b], keptShift: [c] }), SAVE_WORDS.nothingToSave]) {
        assert.doesNotMatch(line, /\?|!|'|\bthe admin\b/, line);
        assert.doesNotMatch(line, /\boverride\b|\bsick/i, line);
    }
});

test('a day’s app words say what the app shows and, where it matters, the year', () => {
    assert.equal(appWords(day({ state: 'not-in-app', pattern: '06:20-14:20' }), 2026), 'Not in the app — 06:20–14:20 on their pattern');
    // Another year's allowance is NAMED, and never "the sheet counts it" — beside a misspelt day the
    // sheet's own total misses (review, 14 Nov 2026).
    assert.equal(appWords(day({ state: 'other-year', appYear: 2027 }), 2026), 'In the app, but from 2027’s allowance — the sheet has it as a 2026 day');
    // …and the sheet's year is the DAY's: a January day named only on a closed slot is the year before's.
    assert.equal(appWords(day({ state: 'other-year', sheetYear: 2025, appYear: 2026 }), 2026), 'In the app, but from 2026’s allowance — the sheet has it as a 2025 day');
    assert.equal(appWords(day({ state: 'spare-week' }), 2026),
        'In the app as annual leave — past the first 4 days of leave in this Spare week, so it costs nothing there');
    assert.equal(appWords(day({ state: 'carried', appYear: 2026 }), 2027),
        'In the app from 2026’s allowance — the sheet counts it in 2027 and carries a day forward from 2026 to pay for it');
    assert.equal(appWords(day({ state: 'differs', drawn: { shift: 'SICK', rdwTime: '', fromPattern: false, type: 'sick' } }), 2026), 'The app shows an absence instead');
    // An absence on a rest day is never drawn: the words say what IS drawn.
    assert.equal(appWords(day({ state: 'differs' }), 2026), 'The app shows a rest day on their pattern instead');
    assert.match(appWords(day({ state: 'worked', drawn: { shift: 'RDW', rdwTime: '06:20-14:20', fromPattern: false, type: 'rdw' } }), 2026),
        /^The app shows Rest Day Working \(RDW\), 06:20–14:20 — work, which an upload would never overwrite$/);
    assert.equal(appWords(day({ state: 'before-start' }), 2026), 'Before their start date in the app, which shows and counts nothing then');
    // A Sunday: what is drawn, which for leave or an absence there is the pattern (review, 14 Nov 2026).
    assert.equal(appWords(day({ state: 'sunday', pattern: '07:15-15:45', drawn: { ...PATTERN, shift: '07:15-15:45' } }), 2026),
        'The app shows 07:15–15:45 on their pattern that Sunday');
    assert.equal(appWords(day({ state: 'sunday', drawn: { shift: 'RDW', rdwTime: '08:00-16:00', fromPattern: false, type: 'rdw' } }), 2026),
        'The app shows Rest Day Working (RDW), 08:00–16:00 that Sunday');
});

test('the figures line shows both sides, the corrected figure only when it differs, and an overdraw as Admin says it', () => {
    assert.equal(figuresLine(person()), 'Sheet: 12 left · App: 12 left');
    assert.equal(figuresLine(person({ sheet: { ...person().sheet, corrected: 10 } })), 'Sheet: 12 left (corrected: 10 left) · App: 12 left');
    assert.equal(figuresLine(person({ sheet: null })), 'Sheet: no totals row · App: 12 left');
    assert.equal(figuresLine(person({ app: { entitlement: null, taken: 0, booked: 0, remaining: null, note: null } })),
        'Sheet: 12 left · App: no allowance on record');
    // "N over allowance" is the Admin banner's own phrase (admin-al-banner.js); "-1 left" was the first cut.
    assert.equal(figuresLine(person({ sheet: { ...person().sheet, remaining: -2, corrected: -2 }, app: { ...person().app, remaining: -1 } })),
        'Sheet: 2 over allowance · App: 1 over allowance');
    assert.equal(figuresLine(person({ sheet: { ...person().sheet, remaining: 0, corrected: 0 } })), 'Sheet: 0 left · App: 12 left');
});

test('a corrected sheet figure says which way each day moved it — a counted Sunday RAISES it', () => {
    const corrected = (/** @type {any[]} */ days, remaining, correctedTo) =>
        personNotes(person({ days, sheet: { ...person().sheet, remaining, corrected: correctedTo } }), 2026)[0];
    assert.equal(corrected([day({ foundIn: 'grid-misspelt', kind: 'leave' }), day({ foundIn: 'grid-misspelt', kind: 'leave' })], 12, 10),
        'Corrected, the sheet says 10 left, not 12 left: its total misses 2 days under another spelling.');
    assert.equal(corrected([day({ foundIn: 'column-e-uncounted', kind: 'leave' })], 12, 11),
        'Corrected, the sheet says 11 left, not 12 left: 1 day is dated over quota with the count beside it left blank.');
    assert.equal(corrected([day({ foundIn: 'grid', kind: 'sunday-counted', state: 'sunday' })], 12, 13),
        'Corrected, the sheet says 13 left, not 12 left: it counts 1 Sunday, and a Sunday is never annual leave.');
    assert.equal(corrected([day({ foundIn: 'grid-misspelt', kind: 'leave' }), day({ foundIn: 'grid', kind: 'sunday-counted', state: 'sunday' })], 13, 12),
        'Corrected, the sheet says 12 left, not 13 left: its total misses 1 day under another spelling; it counts 1 Sunday, and a Sunday is never annual leave.');
    // Leave named only in a comment on a closed slot: the sheet's total misses it, but for a day of its own January,
    // which the YEAR BEFORE pays for, so no figure of this year's moves for it.
    const slot = (/** @type {string} */ date, /** @type {number} */ sheetYear) => day({ foundIn: 'slot-comment', kind: 'leave', date, sheetYear });
    assert.equal(corrected([slot('2026-01-05', 2025), slot('2026-05-04', 2026)], 12, 11),
        'Corrected, the sheet says 11 left, not 12 left: it doesn’t count 1 day named only in a comment on a closed slot.');
    assert.match(corrected([slot('2026-05-04', 2026), slot('2027-01-01', 2026)], 12, 10), /doesn’t count 2 days named only in a comment/, 'next January’s is this year’s too');
    // The owner's rulings on the sheet's own defects (al-leave-file.js → `rulings`): a typed Used, and one
    // name in two slots. Each moves the figure, so each is named — never a sentence that ends in nothing.
    const ruled = (/** @type {any} */ more, remaining, correctedTo) =>
        personNotes(person({ days: [], sheet: { ...person().sheet, remaining, corrected: correctedTo, ...more } }), 2026)[0];
    assert.equal(ruled({ typedUsed: { typed: 24, counted: 21 } }, 0, 3),
        'Corrected, the sheet says 3 left, not 0 left: its Used is typed in as 24 instead of being counted, and the grid holds 21 days under that name.');
    assert.equal(ruled({ doubleSlots: ['2026-12-04'] }, 6, 7),
        'Corrected, the sheet says 7 left, not 6 left: it counts 1 day twice, where the same name fills two slots on Fri 4 December 2026, which is one day of leave.');
    assert.equal(ruled({ doubleSlots: ['2026-12-03', '2026-12-04'] }, 6, 8),
        'Corrected, the sheet says 8 left, not 6 left: it counts 2 days twice, where the same name fills two slots on Thu 3 December 2026 and Fri 4 December 2026, each one day of leave.');
    // Column E dating a day the grid already counts (al-leave-file.js → `countedTwice`).
    assert.equal(ruled({ countedTwice: 1 }, 1, 2),
        'Corrected, the sheet says 2 left, not 1 left: its over-quota column counts 1 day the grid already counts, so that day is taken off twice.');
    // A typed figure the grid agrees with moves nothing, and says nothing.
    assert.deepEqual(personNotes(person({ sheet: { ...person().sheet, typedUsed: { typed: 5, counted: 5 } } }), 2026), []);
    // …nor beside another reason that does move it.
    assert.equal(ruled({ typedUsed: { typed: 5, counted: 5 }, countedTwice: 1 }, 1, 2),
        'Corrected, the sheet says 2 left, not 1 left: its over-quota column counts 1 day the grid already counts, so that day is taken off twice.');
    // One of each cancels out: the figure does not move, so there is nothing to explain.
    assert.deepEqual(personNotes(person({ days: [day({ foundIn: 'grid-misspelt', kind: 'leave' }), day({ foundIn: 'grid', kind: 'sunday-counted', state: 'sunday' })] }), 2026), []);
});

test('the allowance is explained from each side’s own parts, never a cause guessed here', () => {
    assert.deepEqual(personNotes(person(), 2026), []);
    // The sheet's carried-forward days and joiner's reduction; the app's own note (entitlementNote).
    const differs = person({ allowanceDiffers: true, sheet: { ...person().sheet, carriedForward: 2, joinerReduction: 1 } });
    assert.deepEqual(personNotes(differs, 2026), ['The sheet carries 2 days forward from 2025, but not which days they pay for.',
        'The sheet allows 33 (32, plus 2 carried forward, less 1 for starting part way through the year), and the app 32.']);
    // The 2027 allowance holds the day earned on Boxing Day 2026 (15 Nov 2026), and its note names that Boxing Day.
    assert.deepEqual(personNotes(person({ allowanceDiffers: true, app: { ...person().app, entitlement: 33, note: 'Includes 1 day in lieu for working Boxing Day 2026' } }), 2027),
        ['The sheet allows 32, and the app 33 (includes 1 day in lieu for working Boxing Day 2026).']);
    // A Dispatcher whose sheet carries days forward is LOWER in the app: the first cut said the app
    // "adds a day in lieu for each bank holiday worked", which could not be the cause (review, 14 Nov 2026).
    // The app's note is the real one (`entitlementNote`), for an invented Dispatcher credited 5 days in lieu.
    const dispatcher = { name: 'D. Example', role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays: { 2026: 5 } };
    const note = entitlementNote({ member: dispatcher, year: 2026, overrides: [] });
    assert.equal(note, '22 + 5 days in lieu for bank holidays worked', 'premise: the caption the app writes today');
    const disp = personNotes(person({ allowanceDiffers: true, sheet: { ...person().sheet, allowance: 27, carriedForward: 3 },
        app: { ...person().app, entitlement: entitlementFor(dispatcher, 2026, []), note } }), 2026)[1];
    assert.equal(disp, 'The sheet allows 30 (27, plus 3 carried forward), and the app 27 (22 + 5 days in lieu for bank holidays worked).');
    assert.doesNotMatch(disp, /adds/);
});

test('the carry-over is explained, and only what it does not explain is an allowance difference', () => {
    const carried = person({ carried: 3, sheet: { ...person().sheet, carriedForward: 3 } });
    assert.deepEqual(personNotes(carried, 2027),
        ['The sheet carries 3 days forward from 2026; the app takes 3 January days from 2026’s allowance instead, marked as carried below.']);
    const part = personNotes(person({ carried: 2, allowanceDiffers: true, sheet: { ...person().sheet, carriedForward: 3 } }), 2027);
    assert.match(part[0], /carries 3 days forward from 2026; the app takes 2 January days/);
    assert.equal(part[1], 'The sheet carries 1 day forward from 2026, but not which day it pays for.');
    assert.equal(part[2], 'The sheet allows 33 (32, plus 1 carried forward), and the app 32.');
    // Where the choice is, for the January days themselves (owner, 22 Dec 2026): here before they are saved, in
    // Admin once the app holds them.
    const placing = (/** @type {string} */ state, date = '2027-01-04', o = {}) => personNotes(person({ sheet: { ...person().sheet, carriedForward: 3 },
        days: [day({ kind: 'leave', state, date })] }), 2027, o)[0];
    assert.match(placing('not-in-app'), /tick them under “January leave” below\.$/);
    assert.match(placing('not-in-app', undefined, { canTick: false }), /which days they pay for\.$/);   // a copy only checked draws no such fold, and one for a year with none left takes no tick
    assert.match(placing('match'), /move them on the Admin page, under “Which year’s allowance”\.$/);
    const mixed = person({ sheet: { ...person().sheet, carriedForward: 3 }, days: ['not-in-app', 'match'].map((state, i) => day({ kind: 'leave', state, date: `2027-01-0${4 + i}` })) });
    assert.match(personNotes(mixed, 2027, { canTick: false })[0], /which days they pay for\.$/, 'last year is full, and Admin would refuse the one it holds too');
    // Only a January day can be last year's, so with none on the sheet there is nowhere to send the reader.
    for (const state of ['not-in-app', 'match']) {
        assert.equal(placing(state, '2027-03-04'), 'The sheet carries 3 days forward from 2026, but not which days they pay for.', state);
    }
});

test('a January day last year pays for: the fold says how many, what is left, and why no more can move', () => {
    const j = { prev: 2026, dates: ['2027-01-04', '2027-01-05', '2027-01-06'], moved: ['2027-01-04'], left: 2, open: true };
    assert.deepEqual(januaryWords(j), { head: 'January leave — 1 of 3 from 2026’s allowance',
        how: 'Each day comes out of 2027’s allowance. Tick a day that 2026 is paying for.', left: 'After this Save, 2026 has 2 left in the app.' });
    assert.equal(januaryWords({ ...j, left: 0, open: false }).left, 'After this Save, 2026 has 0 left in the app, so no more days can come out of it.');
    assert.equal(januaryWords({ ...j, moved: [], left: 5 }).left, '2026 has 5 left in the app.');
    assert.equal(januaryWords({ ...j, moved: j.dates, left: 0, open: false }).left, 'After this Save, 2026 has 0 left in the app.', 'none left to move: nothing to explain');
    assert.equal(januaryWords({ ...j, left: null, open: false }).left, 'The app has no allowance on record for 2026.');
    const box = { name: 'A. Example', add: 3, swap: 0 };
    assert.equal(confirmWords({ ...box, fromLast: { days: 3, year: 2026 } }), 'Add 3 days of leave (from 2026’s allowance) for A. Example');
    assert.equal(confirmWords({ ...box, fromLast: { days: 2, year: 2026 } }), 'Add 3 days of leave (2 from 2026’s allowance) for A. Example');
    assert.equal(appWords(day({ state: 'match', appYear: 2026 }), 2027), 'In the app as annual leave, from 2026’s allowance');
});

test('the other notes: undated days, a gap nothing explains, a second row', () => {
    assert.match(personNotes(person({ sheet: { ...person().sheet, undated: 1 } }), 2026)[0], /1 more day over quota with no date, so it cannot/);
    assert.match(personNotes(person({ sheet: { ...person().sheet, undated: 3 } }), 2026)[0], /3 more days over quota with no date, so they cannot/);
    assert.deepEqual(personNotes(person({ counts: { figures: 1 }, sheet: { ...person().sheet, corrected: 12 }, app: { ...person().app, remaining: 11 } }), 2026),
        ['The sheet says 12 left and the app 11 left, and nothing on the sheet shows why.']);
    // Overdrawn on either side, in the Admin banner's words: never a bare minus (review, 15 Nov 2026).
    assert.deepEqual(personNotes(person({ counts: { figures: 1 }, sheet: { ...person().sheet, remaining: -2, corrected: -2 }, app: { ...person().app, remaining: 1 } }), 2026),
        ['The sheet says 2 over allowance and the app 1 left, and nothing on the sheet shows why.']);
    assert.match(personNotes(person({ days: [day({ foundIn: 'grid-misspelt', kind: 'leave' })], sheet: { ...person().sheet, remaining: 0, corrected: -1 } }), 2026)[0],
        /^Corrected, the sheet says 1 over allowance, not 0 left: /);
    for (const line of personNotes(person({ counts: { figures: 1 }, days: [day({ foundIn: 'grid-misspelt', kind: 'leave' })],
        sheet: { ...person().sheet, remaining: -1, corrected: -2 }, app: { ...person().app, remaining: -3 } }), 2026)) assert.doesNotMatch(line, /-\d/, line);
    assert.deepEqual(personNotes(person({ otherRows: 1 }), 2026), ['The sheet lists them on 2 rows; this uses the one with their days.']);
    // The other row's days carried forward, when they differ, are said — not chosen between (review, 15 Nov 2026).
    assert.deepEqual(personNotes(person({ otherRows: 1, otherCarry: [2] }), 2026), ['The sheet lists them on 2 rows; this uses the one with their days. '
        + 'The other carries 2 days forward from 2025, and this one 0: only the clerks can say which is right.']);
    assert.match(personNotes(person({ otherRows: 2, otherCarry: [1] }), 2026)[0], / Another carries 1 day forward from 2025, and this one 0/);
    assert.match(personNotes(person({ otherRows: 1, otherCarry: [0], carried: 3, sheet: { ...person().sheet, carriedForward: 3 } }), 2026)[1],
        / The other carries 0 days forward from 2025, and this one 3: /, 'this row’s own carry is the sheet’s figure');
});

test('a chip for every reason a person needs a look — a closed row in that list always says why', () => {
    for (const key of LOOK_KEYS) {
        const chips = chipsFor({ [key]: 1 });
        assert.equal(chips.length, 1, `${key} has no chip`);
        assert.equal(chips[0].key, key);
    }
    // NEEDS_A_LOOK's day states are all among them.
    for (const s of NEEDS_A_LOOK) assert.ok(LOOK_KEYS.includes(s), s);
    // An allowance that differs is a reason on its own, and comes first.
    assert.deepEqual(chipsFor({}, true), [{ key: 'allowance', text: 'allowance differs' }]);
    assert.equal(chipsFor({ 'not-in-app': 2 }, true)[0].key, 'allowance');
    const rest = (/** @type {number} */ n, /** @type {number} */ toAsk, toAdd = 0) => chipsFor({ 'rest-day': n, 'not-in-app': 1 }, false, { toAsk, toAdd }).filter(c => c.text !== '1 not in the app');
    assert.deepEqual(rest(3, 2), [{ key: 'rest-day', text: '2 rest days to ask about' }, { key: 'rest-settled', text: '1 rest day, nothing recorded' }]);
    assert.deepEqual(rest(2, 0), [{ key: 'rest-settled', text: '2 rest days, nothing recorded' }], 'answered, or never asked, it is no longer "to ask about"');
    assert.deepEqual(rest(2, 1, 1), [{ key: 'not-in-app', text: '2 not in the app' }, { key: 'rest-day', text: '1 rest day to ask about' }], 'answered “use a leave day”: to be added, like any day the app lacks');
    // Agreement, Sundays and the explained carry-over get no chip.
    assert.deepEqual(chipsFor({ match: 30, sunday: 4, carried: 3 }), []);
});

test('the chips, singular and plural — no "2 other year" or "2 work recorded"', () => {
    const texts = (/** @type {number} */ n) => chipsFor(Object.fromEntries(LOOK_KEYS.map(k => [k, n]))).map(c => c.text);
    assert.deepEqual(texts(1), ['1 not in the app', '1 rest day to ask about', '1 costs nothing in the app', '1 from another year’s allowance',
        '1 differs', '1 with work recorded', '1 before their start date', '1 only in the app', '1 after the sheet ends',
        '1 undated over quota', 'figures differ']);
    assert.deepEqual(texts(2), ['2 not in the app', '2 rest days to ask about', '2 cost nothing in the app', '2 from another year’s allowance',
        '2 differ', '2 with work recorded', '2 before their start date', '2 only in the app', '2 after the sheet ends',
        '2 undated over quota', 'figures differ']);
});

/** The summary's words alone — the card prints `totalsEntries`' text, coloured by its key. */
const totalsLines = (/** @type {Record<string, number>} */ totals, allowances = 0) => totalsEntries(totals, allowances).map(e => e.text);

test('the summary lines, singular and plural, for differences only', () => {
    assert.deepEqual(totalsLines({ match: 400, sunday: 30, carried: 3, people: 40, needsALook: 0 }), []);
    assert.deepEqual(totalsLines({ 'not-in-app': 1 }), ['1 day of leave on the sheet is not in the app']);
    assert.deepEqual(totalsLines({ 'not-in-app': 3 }), ['3 days of leave on the sheet are not in the app']);
    assert.deepEqual(totalsLines({}, 1), ['1 person’s allowance differs between the sheet and the app']);
    assert.deepEqual(totalsLines({ 'app-only': 2 }, 4),
        ['4 people’s allowances differ between the sheet and the app', '2 days of leave are in the app and not on the sheet']);
    assert.deepEqual(totalsLines({ undated: 8 }), ['8 days over quota are on the sheet with no date, so they cannot be checked']);
    assert.deepEqual(totalsLines({ figures: 1 }), ['1 person’s figures differ with nothing on the sheet to show why']);
    // Explained, so not a reason to look, but told: the sheet may charge the day.
    assert.deepEqual(totalsLines({ 'spare-week': 1 }), ['1 day of leave is past the first 4 days of leave in a Spare week, so it costs nothing in the app']);
    assert.deepEqual(totalsLines({ 'spare-week': 2 }), ['2 days of leave are past the first 4 days of leave in a Spare week, so they cost nothing in the app']);
    for (const key of LOOK_KEYS) {
        assert.equal(totalsLines({ [key]: 1 }).length, 1, `${key} has no summary line`);
        assert.equal(totalsLines({ [key]: 2 }).length, 1, `${key} has no summary line`);
    }
});

test('each summary line carries the kind its chips wear, so the card can colour it like them', () => {
    // The card colours a line by its key through the same declarations as the chips (operations.css),
    // so a key that is not a chip's key would leave its bullet grey with nothing failing.
    const all = Object.fromEntries(LOOK_KEYS.map(k => [k, 2]));
    const entries = totalsEntries(all, 3);
    assert.deepEqual(entries.map(e => e.key), chipsFor(all, true).map(c => c.key),
        'the summary lists its kinds in the chips’ order, the allowance first');
    assert.deepEqual(totalsEntries({ match: 9 }), []);
});

test('every reason somebody is not compared has words of its own — the re-asked one too', () => {
    for (const reason of [...NOT_IMPORTED_REASONS, 'since']) assert.notEqual(reasonWords(reason), 'not compared', reason);
    assert.match(reasonWords('since'), /a new leave file would include them/);
    assert.equal(reasonWords('something-new'), 'not compared');
});

test('the age line: today, yesterday, days ago, old only PAST the limit, and unknown when the file does not say', () => {
    assert.match(ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: 0, maxAge: 14 }).line, /on 6 November 2026 \(today\)/);
    // The London day: saved at 00:30 on 21 July is 23:30 on the 20th in UTC (review, 15 Nov 2026).
    assert.match(ageWords({ saved: '2026-07-20T23:30:00Z', ageDays: 0, maxAge: 14 }).line, /on 21 July 2026 \(today\)/);
    assert.match(ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: 1, maxAge: 14 }).line, /\(yesterday\)/);
    assert.equal(ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: 8, maxAge: 14 }).line,
        'The clerks last saved this sheet on 6 November 2026 (8 days ago). Anything booked since then shows as only in the app.');
    assert.equal(ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: 14, maxAge: 14 }).old, false);
    assert.equal(ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: 15, maxAge: 14 }).old, true);
    // No date at all is UNKNOWN, not "more than 14 days old" — which the file cannot support (review, 14 Nov 2026).
    const unknown = ageWords({ saved: null, ageDays: null, maxAge: 14 });
    assert.deepEqual([unknown.old, unknown.unknown], [false, true]);
    assert.match(unknown.line, /does not say when/);
    assert.equal(ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: 15, maxAge: 14 }).unknown, false);
    // A save time the card could not turn into an age is unknown too: never "(null days ago)".
    assert.deepEqual(ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: null, maxAge: 14 }), { line: unknown.line, old: false, unknown: true });
    assert.doesNotMatch(CARD_WORDS.ageUnknown, /\d+ days old/);
    // A day still to come (a computer's clock set wrong) is never "(today)": it is named, and as unknown as no date.
    const ahead = ageWords({ saved: '2027-02-01T10:00:00Z', ageDays: -35, maxAge: 14 });
    assert.deepEqual([ahead.old, ahead.unknown], [false, true]);
    assert.match(ahead.line, /on 1 February 2027, which is still to come/);
    assert.doesNotMatch(ahead.line, /today|days ago/);
});

test('the voice: calm, and never names the admin — the reader is the admin', () => {
    const sentences = [
        ...Object.keys(FOUND_IN).map(f => sheetWords(f, 'leave')),
        ...DAY_STATES.map(state => appWords(day({ state, appYear: 2025, swapQuestion: true }), 2026)),
        ...chipsFor(Object.fromEntries(LOOK_KEYS.map(k => [k, 2])), true).map(c => c.text),
        ...totalsLines(Object.fromEntries(LOOK_KEYS.map(k => [k, 2])), 2),
        ...[...NOT_IMPORTED_REASONS, 'since'].map(reasonWords),
        ageWords({ saved: '2026-11-06T09:12:00Z', ageDays: 20, maxAge: 14 }).line,
        beyondHeadWords(2026),
        ...personNotes(person({ allowanceDiffers: true, carried: 1, otherRows: 1, counts: { figures: 1 },
            days: [day({ foundIn: 'grid-misspelt', kind: 'leave' })],
            sheet: { ...person().sheet, carriedForward: 2, corrected: 11, undated: 2 } }), 2026),
    ];
    for (const s of sentences) {
        assert.doesNotMatch(s, /!/, s);
        assert.doesNotMatch(s, /\bthe admin\b(?! page)/i, s);
        assert.doesNotMatch(s, /\boverride\b/i, s);
    }
});

test('the counted lines, singular and plural', () => {
    assert.equal(checkedWords(1), 'Checked 1 person against the app. Nothing was saved.');
    assert.equal(checkedWords(40), 'Checked 40 people against the app. Nothing was saved.');
    assert.equal(overallWords(3, 40), '3 of 40 people need a look.');
    // The verb agrees with the one who needs a look, not with the forty (review, 14 Nov 2026).
    assert.equal(overallWords(1, 40), '1 of 40 people needs a look.');
    assert.equal(overallWords(1, 1), 'The one person compared needs a look.');
    assert.equal(overallWords(0, 40), 'All 40 agree with the app.');
    assert.equal(overallWords(0, 1), 'The one person compared agrees with the app.');
    assert.equal(overallWords(0, 0), 'Nobody on the sheet could be compared with the app.');
    assert.match(oldWords(14), /more than 14 days old/);
    assert.equal(unplacedWords(1), '1 Sunday tag on the sheet couldn’t be tied to anybody the app holds.');
    assert.equal(unplacedWords(2), '2 Sunday tags on the sheet couldn’t be tied to anybody the app holds.');
    // Which year's allowance, named — "costs nothing" said otherwise of a day charged to next year.
    assert.equal(appOnlyWords(2026), 'Costs a day of 2026’s allowance in the app');
    assert.equal(appOnlyWords(2027), 'Costs a day of 2027’s allowance in the app');
    assert.equal(appOnlyWords(null), 'Costs nothing in the app');
    assert.equal(beyondHeadWords(2026), 'Leave after the sheet ends that comes out of 2026’s allowance in the app');
    assert.equal(moreDaysWords(1), '1 more day on the sheet that agrees, or that the app cannot hold');
    assert.equal(moreDaysWords(5), '5 more days on the sheet that agree, or that the app cannot hold');
    assert.equal(notComparedWords({ name: 'Z. Example', reason: 'leaver' }), 'Z. Example — no longer on the roster');
});

test('the fixed lines: the offline one says why a cached read is not used, and the closing one where to act', () => {
    assert.match(CARD_WORDS.offline, /this device’s copy could call leave missing that isn’t/);
    assert.match(CARD_WORDS.checkOnly, /nothing has been saved/);
    assert.match(CARD_WORDS.checkOnly, /Change a Shift/);
    assert.match(CARD_WORDS.failed, /Nothing was saved/);
    for (const [key, line] of Object.entries(CARD_WORDS)) {
        assert.doesNotMatch(line, /!/, key);
        assert.doesNotMatch(line, /\bthe admin\b(?! page)/i, key);
    }
});

// ── THE SAVE'S WORDS (Phase 2b, 14 Nov 2026) ────────────────────────────────────────────────────
// Every line the Save, its receipt and its Undo can say, singular and plural, in the names the
// test people use. The browser tests (e2e/operations-al-save.spec.js) read these same functions, so a
// change of wording lands in both.

test('the Save’s question, confirmation and button, singular and plural', () => {
    assert.equal(questionWords('2026-03-03'), `Was ${dayLabel('2026-03-03')} a swapped working day?`);
    assert.equal(confirmWords({ name: 'C. Specimen', add: 1, swap: 0 }), 'Add 1 day of leave for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 2, swap: 1 }),
        'Add 2 days of leave, and count 1 booked rest day as swapped for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 0, swap: 2 }), 'Count 2 booked rest days as swapped for C. Specimen');
    assert.equal(saveButtonWords({ days: 0, people: 0 }), SAVE_WORDS.confirmFirst);
    assert.equal(saveButtonWords({ days: 1, people: 1 }), 'Save 1 day for 1 person');
    assert.equal(saveButtonWords({ days: 5, people: 2 }), 'Save 5 days for 2 people');
    assert.equal(savingWords(0, 1), 'Saving… 0 of 1 day');
    assert.equal(savingWords(2, 5), 'Saving… 2 of 5 days');
    // A Save that sets only allowances writes no day: "0 of 0 days" told the admin nothing (review, 30 Nov 2026).
    assert.equal(savingWords(0, 0, 1), 'Saving… 1 allowance');
    assert.equal(savingWords(0, 0, 2), 'Saving… 2 allowances');
    assert.equal(savingWords(2, 5, 1), 'Saving… 2 of 5 days', 'with days to write, the days are its progress');
    assert.equal(unansweredWords(1), '1 rest day above is still to answer, and won’t be saved until it is.');
    assert.equal(unansweredWords(2), '2 rest days above are still to answer, and won’t be saved until they are.');
    assert.equal(stillDiffersWords([{ text: '1 missing in the app' }, { text: '2 work recorded' }]),
        'Still different after it: 1 missing in the app · 2 work recorded');
    assert.match(afterWords(person()), /^After this Save — /);
});

test('the receipt: what was saved, for whom nothing was — and never "nothing" when that would be a guess', () => {
    const none = new Map();
    assert.deepEqual(receiptWords({ days: 3, people: 2, refused: none }), ['Saved 3 days for 2 people.']);
    assert.deepEqual(receiptWords({ days: 1, people: 1, refused: none }), ['Saved 1 day for 1 person.']);
    assert.deepEqual(receiptWords({ days: 0, people: 0, refused: none }), ['Nothing was saved.']);
    // A Save that stopped where its writes may have landed, the server unread since: the line saying
    // why it stopped goes on alone (operations-al-save.js → runSave).
    assert.deepEqual(receiptWords({ days: 0, people: 0, refused: none, unsure: true }), []);
    assert.deepEqual(receiptWords({ days: 1, people: 1, refused: new Map([['D. Placeholder', ['2026-03-03', '2026-03-04']]]) }), [
        'Saved 1 day for 1 person.',
        `Nothing was saved for D. Placeholder: ${dayLabel('2026-03-03')}, ${dayLabel('2026-03-04')} changed after the check. `
            + 'Their answers are kept; look at them again below.']);
    assert.equal(receiptWords({ days: 0, people: 0, refused: new Map([['D. Placeholder', ['2026-03-03']]]) }).length, 1,
        'a refusal is the whole story: no "Nothing was saved." after it');
    // The read after the Save shows some of a refused person's days landed all the same (a part whose
    // answer was lost, re-run after a colleague's change): "Nothing was saved" would be untrue.
    const both = new Map([['D. Placeholder', ['2026-03-03']], ['E. Example', ['2026-03-04', '2026-03-05']]]);
    assert.deepEqual(receiptWords({ days: 2, people: 1, refused: both, landedFor: new Set(['D. Placeholder', 'E. Example']) }), [
        'Saved 2 days for 1 person.',
        `Some of D. Placeholder’s days were saved, but ${dayLabel('2026-03-03')} changed after the check and was left as it is. Look at them again below.`,
        `Some of E. Example’s days were saved, but ${dayLabel('2026-03-04')}, ${dayLabel('2026-03-05')} changed after the check and were left as they are. Look at them again below.`]);
    assert.match(receiptWords({ days: 2, people: 1, refused: both, landedFor: new Set(['E. Example']) })[1], /^Nothing was saved for D\. Placeholder:/,
        'only the people the read shows saved for');
});

test('a day answered "Rest day — nothing recorded" that already holds leave is never said to stay a rest day before the Save (audit, 16 Dec 2026)', () => {
    const [a, b] = ['2026-03-07', '2026-03-14'];
    assert.equal(answeredNoWords({ leftFree: [a], leftFreeHeld: [a] }),
        `As answered, nothing will be written for this day: the leave on ${dayLabel(a)} stays, costing nothing.`);
    assert.equal(answeredNoWords({ leftFree: [a, b], leftFreeHeld: [b] }),
        `As answered, nothing will be written for these days: ${dayLabel(a)} stays a rest day; the leave on ${dayLabel(b)} stays, costing nothing.`);
    assert.equal(answeredNoWords({ leftFreeHeld: [a] }), '', 'only a day answered "rest day" is named');
});

/** A planned person, the shape al-leave-plan.js returns, with only what the receipt reads. @param {Record<string, any>} [o] @returns {any} */
const planned = (o = {}) => ({ name: 'Q. Example', writes: [{ kind: 'add', date: '2026-03-03' }], allowance: null, leftFree: [], leftFreeHeld: [],
    keptAbsence: [], keptShift: [], keptReplaced: [], ...o });
/** saveReceipt with a Save's outcome as it most often is: one person, nothing refused. @param {Record<string, any>} o */
const receipt = (o) => saveReceipt({ plans: [planned()], saved: new Map(), setNames: [], refused: new Map(), allowancesRefused: [],
    stopped: null, partial: false, readBack: true, sentNothing: false, ...o });

test('A SAVE THAT SENT NOTHING SAYS SO ONCE, and never "part way" (audit, 16 Dec 2026)', () => {
    // Failed before it sent anything: one line, which says nothing was saved — not "Nothing was saved." and then
    // "The Save stopped part way. Check again to see what was saved…", of a Save that stopped at no part.
    assert.deepEqual(receipt({ stopped: 'failed', readBack: false, sentNothing: true }).lines, [SAVE_WORDS.failedBeforeSending]);
    assert.deepEqual(receipt({ stopped: 'not-started', readBack: false, sentNothing: true }).lines, [SAVE_WORDS.notStarted],
        'its own line already says nothing was saved: not twice');
    assert.deepEqual(receipt({ stopped: 'offline', readBack: false, sentNothing: true }).lines, ['Nothing was saved.', SAVE_WORDS.offlineNow]);
    assert.deepEqual(receipt({ stopped: 'unconfirmed', readBack: false, sentNothing: true, unconfirmedLine: 'Reload the page.' }).lines,
        ['Nothing was saved.', 'Reload the page.']);
    assert.deepEqual(receipt({ stopped: 'unconfirmed', readBack: false, sentNothing: true }).lines, [SAVE_WORDS.failedBeforeSending]);
    for (const o of [{ stopped: 'failed' }, { stopped: 'not-started' }, { stopped: 'offline' }]) {
        const r = receipt({ ...o, readBack: false, sentNothing: true });
        assert.equal(r.tone, 'err');
        assert.equal(r.lines.filter(l => /nothing was saved/i.test(l)).length, 1, `${o.stopped}: said once`);
        assert.ok(!r.lines.some(l => /part way/.test(l)), `${o.stopped}: never "part way"`);
    }
    for (const line of [SAVE_WORDS.failedBeforeSending, SAVE_WORDS.dayChanged]) {
        assert.doesNotMatch(line, /!|'|\bthe admin\b|\boverride\b|\bsick/i, line);
    }
});

test('the rest of the receipt: a stop after something was sent, a Save read back whole, and the days left as answered', () => {
    // Stopped where its writes may have landed, unread since: no "nothing", the reason alone.
    assert.deepEqual(receipt({ stopped: 'failed', partial: true, readBack: false }).lines, [SAVE_WORDS.failed]);
    assert.deepEqual(receipt({ stopped: 'offline', partial: true, readBack: false }).lines, [SAVE_WORDS.lost]);
    // Read back whole: it did not stop part way, whatever the Save reported.
    const whole = receipt({ stopped: 'offline', partial: true, saved: new Map([['Q. Example', ['2026-03-03']]]) });
    assert.deepEqual(whole, { lines: ['Saved 1 day for 1 person.'], tone: 'ok' });
    const half = receipt({ plans: [planned(), planned({ name: 'S. Example' })], stopped: 'offline', partial: true, saved: new Map([['Q. Example', ['2026-03-03']]]) });
    assert.deepEqual(half, { lines: ['Saved 1 day for 1 person.', SAVE_WORDS.lost], tone: 'warn' }, 'one person’s leave landed and the other’s did not');
    assert.equal(receipt({ saved: new Map([['Q. Example', ['2026-03-03']]]), refused: new Map([['R. Example', ['2026-03-04']]]) }).tone, 'warn', 'some saved, some not: a check, not a failure');
    // The days left as answered, for each person the Save reached, in a fixed order, then the record's lines.
    const reached = saveReceipt({ plans: [planned({ leftFree: ['2026-03-07', '2026-03-14'], leftFreeHeld: ['2026-03-14'], keptAbsence: ['2026-03-10'],
        keptShift: ['2026-03-11'], keptReplaced: ['2026-03-12'] }), planned({ name: 'S. Example', leftFree: ['2026-03-21'] })],
        saved: new Map([['Q. Example', ['2026-03-03']]]), setNames: [], refused: new Map(), allowancesRefused: [], stopped: null, partial: false,
        readBack: true, sentNothing: false, logLines: [SAVE_WORDS.recorded] });
    assert.deepEqual(reached.lines, ['Saved 1 day for 1 person.',
        leftFreeWords('Q. Example', [{ date: '2026-03-07', held: false }, { date: '2026-03-14', held: true }]),
        keptAbsenceWords('Q. Example', ['2026-03-10']), keptShiftWords('Q. Example', ['2026-03-11']), keptReplacedWords('Q. Example', ['2026-03-12']),
        SAVE_WORDS.recorded], 'S. Example was not reached: their day is not named');
    // An allowance set, named with what the app had.
    const allowance = { year: 2026, old: null, next: 30, app: 32, reason: 'other', lieu: 0, fileDigest: 'x', setBy: 'A. Clerkson' };
    assert.deepEqual(saveReceipt({ plans: [planned({ writes: [], allowance })], saved: new Map(), setNames: ['Q. Example'], refused: new Map(),
        allowancesRefused: [], stopped: null, partial: false, readBack: true, sentNothing: false }).lines,
    ['Set Q. Example’s 2026 allowance to 30, the sheet’s figure (the app had 32).']);
    assert.deepEqual(saveReceipt({ plans: [planned({ writes: [], allowance, keptShift: ['2026-03-11'] })], saved: new Map(), setNames: ['Q. Example'], refused: new Map(),
        allowancesRefused: [], stopped: null, partial: false, readBack: true, sentNothing: false }).lines.slice(1), [keptShiftWords('Q. Example', ['2026-03-11'])], 'reached by their allowance alone');
});

test('WHAT STOPS A SAVE IS SAID UNLESS THE READ AFTER IT SHOWS IT WHOLE: every day landed, and the allowance set or refused', () => {
    const DAY1 = '2026-03-03', DAY2 = '2026-03-04';
    const landed = new Map([['Q. Example', [DAY1]]]);
    // Not read back: what the Save saw confirmed is not the server's word, so the stop is still said — and as a
    // connection LOST, since something was sent.
    assert.deepEqual(receipt({ stopped: 'offline', readBack: false, saved: landed }),
        { lines: ['Saved 1 day for 1 person.', SAVE_WORDS.lost], tone: 'warn' });
    // Read back with one of two days landed: it did stop part way.
    const two = planned({ writes: [{ kind: 'add', date: DAY1 }, { kind: 'add', date: DAY2 }] });
    assert.deepEqual(receipt({ plans: [two], stopped: 'failed', partial: true, saved: landed }),
        { lines: ['Saved 1 day for 1 person.', SAVE_WORDS.failed], tone: 'warn' });
    // Read back with nothing landed: "Nothing was saved" is the server's word now, not a guess.
    assert.deepEqual(receipt({ stopped: 'failed', partial: true }).lines, ['Nothing was saved.', SAVE_WORDS.failed]);
    // A person refused is finished with: read back, the refusal is the whole story and no stop follows it.
    const refused = new Map([['Q. Example', [DAY1]]]);
    assert.deepEqual(receipt({ stopped: 'failed', refused }), { tone: 'err',
        lines: [`Nothing was saved for Q. Example: ${dayLabel(DAY1)} changed after the check. Their answers are kept; look at them again below.`] });
    // …and where the read shows some of a refused person's days landed all the same, the receipt says so.
    assert.deepEqual(receipt({ plans: [two], refused: new Map([['Q. Example', [DAY2]]]), saved: landed }).lines, ['Saved 1 day for 1 person.',
        `Some of Q. Example’s days were saved, but ${dayLabel(DAY2)} changed after the check and was left as it is. Look at them again below.`]);
    // An allowance is part of "whole": the days landed but the figure neither set nor refused is a Save that stopped.
    const allowance = { year: 2026, old: null, next: 30, app: 32, reason: 'other', lieu: 0, fileDigest: 'x', setBy: 'A. Clerkson' };
    const withFigure = planned({ allowance });
    assert.deepEqual(receipt({ plans: [withFigure], stopped: 'offline', partial: true, saved: landed }),
        { lines: ['Saved 1 day for 1 person.', SAVE_WORDS.lost], tone: 'warn' }, 'the figure is not said to be set');
    assert.deepEqual(receipt({ plans: [withFigure], stopped: 'offline', partial: true, saved: landed, setNames: ['Q. Example'] }),
        { lines: ['Saved 1 day for 1 person.', 'Set Q. Example’s 2026 allowance to 30, the sheet’s figure (the app had 32).'], tone: 'ok' });
    // Refused, it is settled too — and a refusal alone is never a calm receipt.
    assert.deepEqual(receipt({ plans: [withFigure], stopped: 'offline', partial: true, saved: landed, allowancesRefused: ['Q. Example'] }),
        { lines: ['Saved 1 day for 1 person.', 'Q. Example’s allowance wasn’t set: it changed after the check. Look at it again below.'], tone: 'warn' });
});

test('the counts are each PERSON’S own: a removal is counted for the person whose plan removes that day', () => {
    const plans = [planned({ name: 'Q. Example', writes: [{ kind: 'add', date: '2026-03-03' }] }),
        planned({ name: 'R. Example', writes: [{ kind: 'remove', date: '2026-03-03' }, { kind: 'add', date: '2026-03-05' }] })];
    const saved = new Map([['Q. Example', ['2026-03-03']], ['R. Example', ['2026-03-03', '2026-03-05']]]);
    assert.deepEqual(savedCounts({ plans, saved }), { days: 3, people: 2, removed: 1 });
    assert.deepEqual(receipt({ plans, saved }).lines, ['Saved 3 days for 2 people, 1 of them removed.']);
});

test('an allowance set from the sheet (owner, 30 Nov 2026): what is offered and why, the confirmation, the button, the receipt, the last Save and its Undo', () => {
    /** @type {any} */ const set = { year: 2026, sheet: 24, app: 22, stored: null, reason: 'lieu', lieu: 2, blocked: null };
    const said = 'The sheet’s 2026 allowance is 24 (22 and 2 days in lieu for bank holidays worked), and the app’s 22.';
    assert.equal(allowanceSetWords(set), `${said} When you confirm below, the Save sets the app’s figure to the sheet’s.`);
    assert.equal(allowanceSetWords(set, { checkOnly: true }), `${said} A Save would set the app’s to the sheet’s, but this copy can’t be saved.`);
    assert.equal(allowanceSetWords({ ...set, sheet: 23, lieu: 1 }),
        'The sheet’s 2026 allowance is 23 (22 and 1 day in lieu for bank holidays worked), and the app’s 22. When you confirm below, the Save sets the app’s figure to the sheet’s.');
    assert.equal(allowanceSetWords({ ...set, sheet: 11, app: 9, reason: 'joiner', lieu: 0 }),
        'The sheet’s 2026 allowance is 11 (for starting part way through the year), and the app’s 9. When you confirm below, the Save sets the app’s figure to the sheet’s.');
    assert.equal(allowanceSetWords({ ...set, sheet: 30, app: 32, reason: 'other', lieu: 0 }),
        'The sheet’s 2026 allowance is 30, and the app’s 32. When you confirm below, the Save sets the app’s figure to the sheet’s.');
    // Never offered where the Save would not set it — on a copy that can be saved or not.
    for (const checkOnly of [false, true]) {
        assert.equal(allowanceSetWords({ ...set, blocked: 'boxing-day' }, { checkOnly }), `${said} A Save won’t set it: the app adds a day in lieu for working Boxing Day `
            + 'to this allowance itself, and the sheet’s figure may already hold it. Ask the clerks which it is.');
        assert.equal(allowanceSetWords({ ...set, sheet: 61, reason: 'other', lieu: 0, blocked: 'range' }, { checkOnly }),
            'The sheet’s 2026 allowance is 61, and the app’s 22. A Save won’t set it: the app can’t hold that figure for 2026.');
    }
    assert.equal(confirmWords({ name: 'C. Specimen', add: 0, swap: 0, allowance: { next: 24, app: 22 } }), 'Set the allowance to 24 (the app has 22) for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 1, swap: 0, remove: 2, allowance: { next: 24, app: 22 } }),
        'Add 1 day of leave, remove 2 days of leave the sheet doesn’t have, and set the allowance to 24 (the app has 22) for C. Specimen');
    assert.equal(saveButtonWords({ days: 0, people: 1, allowances: 1 }), 'Save 1 allowance for 1 person');
    assert.equal(saveButtonWords({ days: 3, people: 2, allowances: 2 }), 'Save 3 days and 2 allowances for 2 people');
    assert.deepEqual(receiptWords({ days: 0, people: 0, refused: new Map(), allowances: { set: [{ name: 'C. Specimen', year: 2026, next: 24, app: 22 }], refused: ['D. Placeholder'] } }),
        ['Set C. Specimen’s 2026 allowance to 24, the sheet’s figure (the app had 22).',
            'D. Placeholder’s allowance wasn’t set: it changed after the check. Look at it again below.']);
    assert.equal(lastSaveWords({ savedAt: null, savedBy: 'A. Clerkson', added: 0, allowances: 1 }), 'This sheet was last saved here by A. Clerkson, setting 1 allowance.');
    assert.equal(lastSaveWords({ savedAt: null, savedBy: 'A. Clerkson', added: 1, allowances: 2 }),
        'This sheet was last saved here by A. Clerkson, adding 1 day of leave and setting 2 allowances.');
    assert.equal(undoConfirmWords(0, 0, 0, 0, 1), 'This puts back the 1 allowance the Save set to what it was — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(1, 0, 0, 0, 2),
        'This takes back the 1 day of leave the Save added, and puts back the 2 allowances it set to what they were — except any that somebody has changed since.');
    // The Undo: a figure put back to a number, or to the app's own where the Save set the first; one set since, kept.
    // A Save that changed no day is never said to have taken no day back.
    assert.deepEqual(undoneWords({ removed: [], kept: [], gone: [], did: 'allowances', allowancesBack: [{ name: 'C. Specimen', year: 2026, old: null },
        { name: 'D. Placeholder', year: 2026, old: 23 }], allowancesKept: [{ name: 'E. Example', year: 2026 }] }),
    ['Put C. Specimen’s 2026 allowance back to the app’s own figure.', 'Put D. Placeholder’s 2026 allowance back to 23.',
        'E. Example’s 2026 allowance was kept, because it has changed since.']);
    assert.deepEqual(undoneWords({ removed: [], kept: ['C. Specimen|2026-03-03'], gone: [], allowancesBack: [{ name: 'C. Specimen', year: 2026, old: 23 }] }),
        ['Put C. Specimen’s 2026 allowance back to 23.', SAVE_WORDS.undoNothing, `1 day was kept, because it has changed since: C. Specimen, ${dayLabel('2026-03-03')}.`],
        'with days of its own that all changed, the days’ line is still said');
    for (const line of [allowanceSetWords(set), allowanceSetWords({ ...set, blocked: 'boxing-day' }), allowanceSetWords({ ...set, blocked: 'range' }),
        allowanceSetWords(set, { checkOnly: true }), confirmWords({ name: 'C. Specimen', add: 0, swap: 0, allowance: { next: 24, app: 22 } })]) {
        assert.doesNotMatch(line, /!|'|\bthe admin\b|\boverride\b/i, line);
    }
});

test('a day answered "Rest day — nothing recorded" is named in the receipt: a Save never does nothing silently', () => {
    assert.equal(leftFreeWords('C. Specimen', [{ date: '2026-03-03', held: false }]),
        `For C. Specimen, ${dayLabel('2026-03-03')} was left as a rest day, as answered: nothing was written.`);
    assert.equal(leftFreeWords('C. Specimen', [{ date: '2026-03-03', held: false }, { date: '2026-03-10', held: true }]),
        `For C. Specimen, ${dayLabel('2026-03-03')}, ${dayLabel('2026-03-10')} were left as rest days, as answered: nothing was written. `
        + `The leave already recorded on ${dayLabel('2026-03-10')} was left as it is.`, 'answering never deletes, and the Calendar still shows that leave');
});

test('the refusals each say why, and what to do instead', () => {
    assert.equal(refusalWords('age-unknown', { maxAge: 14 }),
        'It isn’t clear when the clerks last saved this sheet, so it can’t be saved. Ask the clerks for a fresh copy and make a new leave file.');
    assert.equal(refusalWords('too-old', { maxAge: 14 }),
        'This copy is more than 14 days old, so it can’t be saved. Ask the clerks for a fresh copy and make a new leave file.');
    assert.equal(refusalWords('older-copy', { maxAge: 14, newest: { clerksLastSaved: '2026-11-10T09:00:00Z', savedAt: new Date('2026-11-12T12:00:00Z') } }),
        'A newer copy of this sheet, saved by the clerks on 10 November 2026, was saved here on 12 November 2026. '
        + 'This copy is older, so it can’t be saved: it could put back leave cancelled since.');
    assert.match(refusalWords('older-copy', { maxAge: 14, newest: { clerksLastSaved: '2026-11-10T09:00:00Z', savedAt: null } }),
        /saved by the clerks on 10 November 2026, was saved here\. /, 'no stamp yet: the day it was saved here is left out, not guessed');
    assert.match(refusalWords('older-copy', { maxAge: 14, newest: { clerksLastSaved: '2026-07-20T23:30:00Z', savedAt: new Date('2026-07-21T23:15:00Z') } }),
        /saved by the clerks on 21 July 2026, was saved here on 22 July 2026\. /, 'both days are London’s');
    assert.match(lastSaveWords({ savedAt: new Date(NaN), savedBy: 'A. Clerkson', added: 1 }), /^This sheet was last saved here on — by A\. Clerkson/,
        'an unreadable stamp reads as no date, never a fault');
    assert.equal(refusalWords('old-year', { maxAge: 14, year: 2024 }),
        'This is the 2024 sheet. Only this year’s sheet and last year’s can be saved here, so this one is a check only.');
    assert.match(refusalWords('old-year', { maxAge: 14 }), /^This is an earlier year’s sheet\. /, 'no year given: still a sentence');
});

test('the last Save and its Undo, singular and plural', () => {
    assert.equal(lastSaveWords({ savedAt: new Date('2026-11-14T10:00:00Z'), savedBy: 'A. Clerkson', added: 1 }),
        'This sheet was last saved here on 14 November 2026 by A. Clerkson, adding 1 day of leave.');
    assert.equal(lastSaveWords({ savedAt: null, savedBy: 'A. Clerkson', added: 2 }),
        'This sheet was last saved here by A. Clerkson, adding 2 days of leave.');
    // A later Save added nothing (al-leave-log.js → `undoable`): the line never calls this one the last.
    assert.equal(lastSaveWords({ savedAt: new Date('2026-11-14T10:00:00Z'), savedBy: 'A. Clerkson', added: 1, latest: false }),
        'The last Save here that changed leave was on 14 November 2026 by A. Clerkson, adding 1 day of leave. Later Saves changed none.');
    assert.equal(undoConfirmWords(1), 'This takes back the 1 day of leave the Save added — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(3), 'This takes back the 3 days of leave the Save added — except any that somebody has changed since.');
    assert.deepEqual(undoneWords({ removed: [], kept: ['C. Specimen|2026-03-03'], gone: [] }), [SAVE_WORDS.undoNothing,
        `1 day was kept, because it has changed since: C. Specimen, ${dayLabel('2026-03-03')}.`]);
    // An Undo cut short is finished by pressing it again: what it took back the first time is gone now.
    assert.deepEqual(undoneWords({ removed: [], kept: [], gone: ['C. Specimen|2026-03-02', 'C. Specimen|2026-03-05'] }), [SAVE_WORDS.undoAllGone]);
    assert.deepEqual(undoneWords({ removed: [], kept: ['C. Specimen|2026-03-03'], gone: ['C. Specimen|2026-03-02'] }), [SAVE_WORDS.undoNothingLeft,
        `1 day was kept, because it has changed since: C. Specimen, ${dayLabel('2026-03-03')}.`, '1 day was already gone.']);
    assert.deepEqual(undoneWords({ removed: ['C. Specimen|2026-03-02'], kept: [], gone: [] }), ['Took back 1 day of leave.']);
    assert.deepEqual(undoneWords({ removed: ['C. Specimen|2026-03-02', 'C. Specimen|2026-03-05'], kept: ['C. Specimen|2026-03-03'],
        gone: ['C. Specimen|2026-03-06', 'C. Specimen|2026-03-09'] }), [
        'Took back 2 days of leave.',
        `1 day was kept, because it has changed since: C. Specimen, ${dayLabel('2026-03-03')}.`,
        '2 days were already gone.']);
    assert.deepEqual(undoneWords({ removed: ['C. Specimen|2026-03-02'], kept: ['C. Specimen|2026-03-03', 'C. Specimen|2026-03-04'], gone: ['C. Specimen|2026-03-06'] }).slice(1), [
        `2 days were kept, because they have changed since: C. Specimen, ${dayLabel('2026-03-03')}; C. Specimen, ${dayLabel('2026-03-04')}.`,
        '1 day was already gone.']);
});

test('a fault in the check after a Save says so without contradicting the receipt above it', () => {
    assert.match(SAVE_WORDS.recheckFailed, /Check again/);
    assert.doesNotMatch(SAVE_WORDS.recheckFailed, /Nothing was saved/);
});

test('the lines a Save or an Undo ends on when it could not finish each say what to do next (review, 15 Nov 2026)', () => {
    // Nothing was sent: the store could not load. Never "stopped part way", which would send the reader to look.
    assert.match(SAVE_WORDS.notStarted, /nothing was saved/);
    assert.match(SAVE_WORDS.undoNotStarted, /nothing was taken back/);
    // An Undo that could not read the records sent nothing either, and its button is still on screen.
    for (const line of [SAVE_WORDS.undoOffline, SAVE_WORDS.undoUnread]) {
        assert.match(line, /nothing was taken back\. .*[Ss]elect Undo again/);
        assert.doesNotMatch(line, /part way/);
    }
    assert.match(SAVE_WORDS.undoOffline, /^You’re offline/);
    // Landed, but the log is not written yet: undoable only once it is, and the reader is told how.
    assert.match(SAVE_WORDS.notRecordedYet, /can’t be undone until it is.*Check again with a connection/);
    // Recorded, but the logs could not be read back: the Undo comes with the next check.
    assert.match(SAVE_WORDS.recordedUndoLater, /^This Save is recorded\. .*check again with a connection/);
    // An Undo cut short is finished by pressing it again, and nothing it took back comes back.
    assert.match(SAVE_WORDS.undoStopped, /Select Undo again to finish it/);
    assert.doesNotMatch(SAVE_WORDS.undoStopped, /Nothing about it was recorded/);
});

test('the Save’s voice: calm, never "override", never names the admin — the reader is the admin', () => {
    const lines = [
        ...Object.values(SAVE_WORDS),
        questionWords('2026-03-03'), confirmWords({ name: 'C. Specimen', add: 2, swap: 1 }), saveButtonWords({ days: 2, people: 1 }),
        unansweredWords(2), savingWords(1, 2),
        ...['age-unknown', 'too-old', 'older-copy', 'old-year'].map(c => refusalWords(/** @type {any} */ (c), { maxAge: 14, year: 2024 })),
        ...receiptWords({ days: 2, people: 1, refused: new Map([['D. Placeholder', ['2026-03-03']]]) }),
        ...receiptWords({ days: 2, people: 1, refused: new Map([['D. Placeholder', ['2026-03-03']]]), landedFor: new Set(['D. Placeholder']) }),
        leftFreeWords('C. Specimen', [{ date: '2026-03-03', held: true }]),
        lastSaveWords({ savedAt: null, savedBy: 'A. Clerkson', added: 2 }), lastSaveWords({ savedAt: null, savedBy: 'A. Clerkson', added: 2, latest: false }), undoConfirmWords(2),
        ...undoneWords({ removed: ['C. Specimen|2026-03-02'], kept: ['C. Specimen|2026-03-03'], gone: ['C. Specimen|2026-03-04'] }),
    ];
    for (const s of lines) {
        assert.doesNotMatch(s, /!/, s);
        assert.doesNotMatch(s, /\bthe admin\b(?! page)/i, s);
        assert.doesNotMatch(s, /\boverride\b/i, s);
        assert.doesNotMatch(s, /\bcoming soon\b/i, s);
    }
});

test('leave the sheet lacks: every verdict has its own line, and only a removal says the Save removes it', () => {
    assert.deepEqual(Object.keys(REMOVAL_WORDS).sort(), [...REMOVAL_VERDICTS].sort());
    for (const v of REMOVAL_VERDICTS) assert.ok(REMOVAL_WORDS[v].length > 20, `${v} says something`);
    assert.match(REMOVAL_WORDS.remove, /removes it/);
    for (const v of REMOVAL_VERDICTS.filter(x => x !== 'remove')) assert.doesNotMatch(REMOVAL_WORDS[v], /^The Save removes/, v);
    // Asked, not kept: a swapped day is the admin's to decide (owner, 29 Nov 2026), so its line is the question.
    assert.equal(REMOVAL_WORDS.replaced, 'Remove this leave? It was recorded over a swapped or changed day, so the day goes back to what the roster has for it.');
    // Flagged, not kept: a week not yet worked says what happens to it instead.
    assert.match(REMOVAL_WORDS['roster-week'], /once the week has been worked/);
    assert.match(REMOVAL_WORDS['no-totals'], /^Kept: .*no totals row/);
    assert.match(SAVE_WORDS.intro, /removed, and an allowance that differs is set to the sheet’s figure/);
});

// Review, 30 Nov 2026: a roster week not yet worked said "It is removed once the week has been worked" of a day that,
// once the week was over, was kept or asked about. Its line now follows the verdict it falls to (`afterWeek`).
test('a roster week not yet worked says what its day becomes once the week has been worked — removed, or asked', () => {
    assert.equal(removalNote({ removal: 'roster-week', afterWeek: 'remove' }), REMOVAL_WORDS['roster-week']);
    assert.match(REMOVAL_WORDS['roster-week'], /A Save removes it once the week has been worked\.$/);
    assert.equal(removalNote({ removal: 'roster-week', afterWeek: 'replaced' }), ROSTER_WEEK_ASKED);
    assert.match(ROSTER_WEEK_ASKED, /a Save asks before removing it\.$/);
    assert.doesNotMatch(ROSTER_WEEK_ASKED, /removes it|is removed|\?|!|'/, 'promises no removal, asks nothing yet, calm, curly apostrophes');
    for (const a of [{ removal: 'roster-week', afterWeek: 'remove' }, { removal: 'roster-week', afterWeek: 'replaced' }]) {
        assert.equal(removalNote(a, { checkOnly: true }), removalNote(a), 'a forecast, the same on a check-only card');
    }
    // Every other verdict says its own words, and a check-only card's two lines promise no Save.
    for (const v of REMOVAL_VERDICTS.filter(x => x !== 'roster-week')) assert.equal(removalNote({ removal: v, afterWeek: null }), REMOVAL_WORDS[v], v);
    assert.equal(removalNote({ removal: 'remove' }, { checkOnly: true }), REMOVAL_CHECK_ONLY);
    assert.equal(removalNote({ removal: 'replaced' }, { checkOnly: true }), REPLACED_CHECK_ONLY);
    assert.equal(removalNote({ removal: 'newer' }, { checkOnly: true }), REMOVAL_WORDS.newer);
});

test('on a card that cannot be saved, the removal line promises no Save — the card says it is a check only', () => {
    assert.doesNotMatch(REMOVAL_CHECK_ONLY, /^The Save removes|once you confirm/);
    assert.match(REMOVAL_CHECK_ONLY, /can’t be saved/);
    assert.doesNotMatch(REMOVAL_CHECK_ONLY, /!|'/, 'calm, with curly apostrophes');
    // Nor does a swapped day's line ask a question no answer to could be saved.
    assert.equal(REPLACED_CHECK_ONLY, 'Not on the sheet, but recorded over a swapped or changed day, so a Save would ask before removing it. This copy can’t be saved.');
    assert.doesNotMatch(REPLACED_CHECK_ONLY, /\?|!|'/, 'no question, calm, with curly apostrophes');
});

test('sheet leave over a shift (owner, 29 Nov 2026): the question, its answers, the counts, the receipt, the Undo — and none on a check only', () => {
    const shift = { shift: '06:20-14:20', rdwTime: '', fromPattern: false, type: 'shift' };
    const d = { state: 'differs', pattern: '06:20-14:20', drawn: shift, shiftQuestion: true };
    assert.equal(appWords(/** @type {any} */ (d), 2026, true), 'The app shows a shift, 06:20–14:20 instead. Was it leave?');
    assert.equal(appWords(/** @type {any} */ (d), 2026, false), 'The app shows a shift, 06:20–14:20 instead', 'a check only asks nothing');
    assert.equal(appWords(/** @type {any} */ ({ ...d, shiftQuestion: false }), 2026, true), 'The app shows a shift, 06:20–14:20 instead', 'unasked, as it was');
    assert.equal(ASKED_CHECK_ONLY, 'A Save would ask whether this was leave, but this copy can’t be saved. To change the day now, use Change a Shift on the Admin page.');
    assert.equal(shiftQuestionWords('2026-03-03'), `The app shows a shift on ${dayLabel('2026-03-03')}. Was it leave?`);
    assert.equal(SAVE_WORDS.keepShift, 'No, keep the shift');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 1, swap: 0, overShift: 1 }), 'Add 1 day of leave over a shift for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 2, swap: 0, overShift: 2 }), 'Add 2 days of leave over shifts for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 3, swap: 0, overShift: 1 }), 'Add 3 days of leave, 1 of them over a shift for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 3, swap: 0, overAbsence: 1, overShift: 2 }),
        'Add 3 days of leave, 1 of them over an absence and 2 over shifts for C. Specimen');
    assert.equal(unansweredWords(1, 0, 0, 1), '1 day above shown as a shift is still to answer, and won’t be saved until it is.');
    assert.equal(unansweredWords(2, 0, 0, 2), '2 days above shown as a shift are still to answer, and won’t be saved until they are.');
    assert.equal(unansweredWords(2, 0, 0, 1), '2 days above are still to answer, and won’t be saved until they are.', 'a rest day and a shift');
    assert.equal(keptShiftWords('C. Specimen', ['2026-03-03']),
        `For C. Specimen, ${dayLabel('2026-03-03')} was left as a shift, as answered: nothing was written.`);
    assert.equal(keptShiftWords('C. Specimen', ['2026-03-03', '2026-03-04']),
        `For C. Specimen, ${dayLabel('2026-03-03')}, ${dayLabel('2026-03-04')} were left as shifts, as answered: nothing was written.`);
    assert.equal(undoConfirmWords(1, 0, 0, 1),
        'This takes back the 1 day of leave the Save added, putting back the shift under it — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(3, 0, 1, 1),
        'This takes back the 3 days of leave the Save added, putting back the absence under 1 of them and the shift under 1 of them — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(2, 1, 0, 2), 'This takes back the 2 days of leave the Save added, putting back the shifts under them, and puts back the 1 day it removed — except any that somebody has changed since.');
    assert.deepEqual(undoneWords({ removed: [], kept: [], gone: [], reshifted: ['C. Specimen|2026-03-03'] }),
        ['Took back 1 day of leave the Save wrote over a shift, and put the shift back.']);
    assert.deepEqual(undoneWords({ removed: [], kept: [], gone: ['C. Specimen|2026-03-04'], reshifted: ['C. Specimen|2026-03-02', 'C. Specimen|2026-03-03'] }),
        ['Took back 2 days of leave the Save wrote over a shift, and put the shifts back.', '1 day was already gone.']);
    const lines = [appWords(/** @type {any} */ (d), 2026, true), ASKED_CHECK_ONLY, shiftQuestionWords('2026-03-03'), SAVE_WORDS.keepShift,
        confirmWords({ name: 'C. Specimen', add: 3, swap: 0, overAbsence: 1, overShift: 2 }), unansweredWords(1, 0, 0, 1),
        keptShiftWords('C. Specimen', ['2026-03-03']), undoConfirmWords(3, 0, 1, 1), ...undoneWords({ removed: [], kept: [], gone: [], reshifted: ['x|2026-03-03'] })];
    for (const line of lines) {
        assert.doesNotMatch(line, /!|'/, `calm, with curly apostrophes: ${line}`);
        // "the Admin page" is the page's name; "the admin" the person, never named to the admin (header).
        assert.doesNotMatch(line, /\bthe admin\b/, line);
        assert.doesNotMatch(line, /\boverride\b/i, line);
    }
});

test('leave only the app holds over a swapped or changed day (owner, 29 Nov 2026): the question, its answers, the counts, the receipt', () => {
    assert.equal(replacedQuestionWords('2026-03-03'), `Remove the leave on ${dayLabel('2026-03-03')}? It was recorded over a swapped or changed day.`);
    assert.equal(SAVE_WORDS.removeReplaced, 'Yes, remove it');
    assert.equal(SAVE_WORDS.keepReplaced, 'No, keep it');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 0, swap: 0, remove: 1, overSwap: 1 }),
        'Remove 1 day of leave the sheet doesn’t have, recorded over a swapped or changed day for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 0, swap: 0, remove: 2, overSwap: 2 }),
        'Remove 2 days of leave the sheet doesn’t have, recorded over swapped or changed days for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 1, swap: 0, remove: 3, overSwap: 1 }),
        'Add 1 day of leave, and remove 3 days of leave the sheet doesn’t have, 1 of them recorded over a swapped or changed day for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 0, swap: 0, remove: 1 }), 'Remove 1 day of leave the sheet doesn’t have for C. Specimen',
        'with none over a swap, as before');
    assert.equal(unansweredWords(1, 0, 1), '1 day of leave above recorded over a swapped or changed day is still to answer, and won’t be saved until it is.');
    assert.equal(unansweredWords(2, 0, 2), '2 days of leave above recorded over swapped or changed days are still to answer, and won’t be saved until they are.');
    assert.equal(unansweredWords(2, 0, 1), '2 days above are still to answer, and won’t be saved until they are.', 'a rest day and a swapped day');
    assert.equal(unansweredWords(2, 1, 1), '2 days above are still to answer, and won’t be saved until they are.', 'an absence and a swapped day');
    assert.equal(unansweredWords(1), '1 rest day above is still to answer, and won’t be saved until it is.', 'neither, as before');
    assert.equal(keptReplacedWords('C. Specimen', ['2026-03-03']),
        `For C. Specimen, the leave on ${dayLabel('2026-03-03')} was kept, as answered: nothing was removed.`);
    assert.equal(keptReplacedWords('C. Specimen', ['2026-03-03', '2026-03-04']),
        `For C. Specimen, the leave on ${dayLabel('2026-03-03')}, ${dayLabel('2026-03-04')} was kept, as answered: nothing was removed.`);
    const lines = [REMOVAL_WORDS.replaced, REPLACED_CHECK_ONLY, replacedQuestionWords('2026-03-03'), SAVE_WORDS.removeReplaced, SAVE_WORDS.keepReplaced,
        confirmWords({ name: 'C. Specimen', add: 1, swap: 0, remove: 3, overSwap: 1 }), unansweredWords(1, 0, 1), unansweredWords(2, 0, 2),
        keptReplacedWords('C. Specimen', ['2026-03-03'])];
    for (const s of lines) {
        assert.doesNotMatch(s, /!|'/, `calm, with curly apostrophes: ${s}`);
        assert.doesNotMatch(s, /\bthe admin\b|\boverride\b/i, s);
    }
});

test('a Save that removes: its confirmation, its receipt, the last Save and its Undo', () => {
    assert.equal(confirmWords({ name: 'C. Specimen', add: 0, swap: 0, remove: 1 }), 'Remove 1 day of leave the sheet doesn’t have for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 2, swap: 1, remove: 3 }),
        'Add 2 days of leave, count 1 booked rest day as swapped, and remove 3 days of leave the sheet doesn’t have for C. Specimen');
    const none = new Map();
    assert.deepEqual(receiptWords({ days: 3, people: 2, refused: none, removed: 1 }), ['Saved 3 days for 2 people, 1 of them removed.']);
    assert.deepEqual(receiptWords({ days: 2, people: 1, refused: none, removed: 2 }), ['Removed 2 days of leave for 1 person.']);
    assert.equal(lastSaveWords({ savedAt: null, savedBy: 'A. Clerkson', added: 0, removed: 2 }),
        'This sheet was last saved here by A. Clerkson, removing 2 days.');
    assert.equal(lastSaveWords({ savedAt: null, savedBy: 'A. Clerkson', added: 1, removed: 1 }),
        'This sheet was last saved here by A. Clerkson, adding 1 day of leave and removing 1 day.');
    assert.equal(undoConfirmWords(0, 2), 'This puts back the 2 days of leave the Save removed — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(1, 1),
        'This takes back the 1 day of leave the Save added and puts back the 1 day it removed — except any that somebody has changed since.');
    assert.deepEqual(undoneWords({ removed: [], kept: [], gone: [], restored: ['C. Specimen|2026-03-02'] }),
        ['Put back 1 day of leave the Save had removed.']);
    assert.deepEqual(undoneWords({ removed: ['C. Specimen|2026-03-02'], kept: [], gone: [], restored: ['C. Specimen|2026-03-03', 'C. Specimen|2026-03-04'] }),
        ['Took back 1 day of leave.', 'Put back 2 days of leave the Save had removed.']);
    // An Undo that changed nothing names the days the Save itself changed: a Save that only removed
    // leave added no day, so "every day it added" described nothing it did.
    const kept = { removed: [], kept: ['C. Specimen|2026-03-03'], gone: [] };
    assert.equal(undoneWords({ ...kept, did: 'removed' })[0], 'Nothing was put back: every day it removed has changed since.');
    assert.equal(undoneWords({ ...kept, did: 'both' })[0], 'Nothing was undone: every day it added or removed has changed since.');
    // …and with a day gone as well, still by what the Save did (30 Nov 2026): a day gone is one it added, but a
    // day kept may be one it removed, so "each day it added has changed since" was untrue of a Save that removed too.
    const keptAndGone = { removed: [], kept: ['C. Specimen|2026-03-03'], gone: ['C. Specimen|2026-03-02'] };
    assert.equal(undoneWords({ ...keptAndGone, did: 'both' })[0], 'Nothing was undone: each day it added or removed has changed since, or is already gone.');
    assert.equal(undoneWords({ ...keptAndGone, did: 'added' })[0], SAVE_WORDS.undoNothingLeft);
    assert.equal(undoneWords({ removed: [], kept: [], gone: ['C. Specimen|2026-03-02'], did: 'both' })[0], SAVE_WORDS.undoNothingLeftBoth);
    assert.equal(SAVE_WORDS.undoAlreadyDone, 'This Save had already been undone, so nothing was changed.');
    assert.equal(undoneWords(kept)[0], SAVE_WORDS.undoNothing);
});

test('sheet leave over an absence (owner, 29 Nov 2026): the question, its answers, the counts — always “absence”, never the reason for one', () => {
    const absent = { shift: 'SICK', rdwTime: '', fromPattern: false, type: 'sick' };
    assert.equal(appWords(day({ state: 'differs', pattern: '06:00-14:00', drawn: absent, absenceQuestion: true }), 2026, true),
        'The app shows an absence instead. Was it leave?');
    assert.equal(appWords(day({ state: 'differs', pattern: '06:00-14:00', drawn: absent }), 2026), 'The app shows an absence instead',
        'unasked, the line is as it was');
    assert.equal(absenceQuestionWords('2026-03-03'), `The app shows an absence on ${dayLabel('2026-03-03')}. Was it leave?`);
    assert.equal(SAVE_WORDS.leave, 'Yes, leave — uses a leave day');
    assert.equal(SAVE_WORDS.absence, 'No, keep the absence');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 1, swap: 0, overAbsence: 1 }), 'Add 1 day of leave over an absence for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 2, swap: 0, overAbsence: 2 }), 'Add 2 days of leave over absences for C. Specimen');
    assert.equal(confirmWords({ name: 'C. Specimen', add: 3, swap: 1, overAbsence: 1 }),
        'Add 3 days of leave, 1 of them over an absence, and count 1 booked rest day as swapped for C. Specimen');
    assert.equal(unansweredWords(1, 1), '1 day above shown as an absence is still to answer, and won’t be saved until it is.');
    assert.equal(unansweredWords(2, 2), '2 days above shown as an absence are still to answer, and won’t be saved until they are.');
    assert.equal(unansweredWords(3, 1), '3 days above are still to answer, and won’t be saved until they are.');
    assert.equal(keptAbsenceWords('C. Specimen', ['2026-03-03']),
        `For C. Specimen, ${dayLabel('2026-03-03')} was left as an absence, as answered: nothing was written.`);
    assert.equal(keptAbsenceWords('C. Specimen', ['2026-03-03', '2026-03-04']),
        `For C. Specimen, ${dayLabel('2026-03-03')}, ${dayLabel('2026-03-04')} were left as absences, as answered: nothing was written.`);
    assert.equal(undoConfirmWords(1, 0, 1),
        'This takes back the 1 day of leave the Save added, putting back the absence under it — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(3, 2, 1), 'This takes back the 3 days of leave the Save added, putting back the absence under 1 of them, '
        + 'and puts back the 2 days it removed — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(2, 0, 2),
        'This takes back the 2 days of leave the Save added, putting back the absences under them — except any that somebody has changed since.');
    assert.equal(undoConfirmWords(2, 1), 'This takes back the 2 days of leave the Save added and puts back the 1 day it removed — except any that somebody has changed since.',
        'with none over an absence, as before');
    assert.deepEqual(undoneWords({ removed: ['C. Specimen|2026-03-02'], kept: [], gone: [], reabsent: ['C. Specimen|2026-03-03'] }),
        ['Took back 1 day of leave.', 'Took back 1 day of leave the Save wrote over an absence, and put the absence back.']);
    assert.deepEqual(undoneWords({ removed: [], kept: [], gone: ['C. Specimen|2026-03-04'], reabsent: ['C. Specimen|2026-03-02', 'C. Specimen|2026-03-03'] }),
        ['Took back 2 days of leave the Save wrote over an absence, and put the absences back.', '1 day was already gone.']);
    const lines = [appWords(day({ state: 'differs', drawn: absent, absenceQuestion: true }), 2026, true), absenceQuestionWords('2026-03-03'),
        SAVE_WORDS.leave, SAVE_WORDS.absence, confirmWords({ name: 'C. Specimen', add: 3, swap: 0, overAbsence: 1 }), unansweredWords(2, 1),
        unansweredWords(1, 1), keptAbsenceWords('C. Specimen', ['2026-03-03']), undoConfirmWords(3, 2, 1),
        ...undoneWords({ removed: [], kept: [], gone: [], reabsent: ['C. Specimen|2026-03-02'] })];
    for (const s of lines) {
        assert.doesNotMatch(s, /\bsick(ness)?\b/i, `never the reason (GDPR): ${s}`);
        assert.doesNotMatch(s, /!|'/, `calm, with curly apostrophes: ${s}`);
        assert.doesNotMatch(s, /\bthe admin\b|\boverride\b/i, s);
    }
});

// @ts-check
// @lane hygiene
/**
 * al-leave-plan.test.mjs — what one Save of the Annual Leave sheet writes, what its log says, and
 * what an Undo may take back (al-leave-plan.js, al-leave-log.js and their headers).
 * Run: node scripts/run-tests.mjs test/al-leave-plan.test.mjs   (part of `npm run test:hygiene`)
 *
 * Every person here is INVENTED. They borrow the real roster PATTERNS, because a member needs a line to
 * have rest days at all, but no real name, date of leave or figure appears.
 *
 * THE COMPARISON IS THE REAL ONE. Each person is compared by `comparePerson` (al-leave-compare.js) over
 * records shaped as Firestore returns them, so a test of the plan is a test of what the card would
 * really hand it — the states, the swap question and the winning record all come from the app's own
 * rules. Two guards do not trust a state at all (a Sunday, Christmas), and those are tested on days
 * built by hand, because no honest comparison produces them.
 *
 * THE DATES ARE FOUND, NOT WRITTEN DOWN, from each member's pattern, as al-leave-compare.test.mjs
 * finds them. Nothing reads a clock.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANSWERS, ABSENCE_ANSWERS, SHIFT_ANSWERS, isShiftQuestion, REPLACED_ANSWERS, isReplacedQuestion, dayKey, parseDayKey, writableDate, questionsFor, planPerson,
    writeFor, writesFor, saveTotals, recordsAfter, saveRefusal, oldestSaveableYear,
    questionKinds, carryAnswers, ANSWERS_BY_KIND, WRITING_ANSWERS, removableDate, saveParts, januaryDays, withinLastYear } from '../al-leave-plan.js';
import { LOG_MAX_DAYS, LOG_MAX_ALLOWANCES, HELD_STATES, judgeUploads, logLists, logFields, planUndo, landedWrites, changedDays, logCounts,
    logBegan, saveStart, uploadLogYears, oldestKeptLogYear } from '../al-leave-log.js';
import { receiptWords, savedCounts } from '../al-leave-words.js';
import { comparePerson, DAY_STATES } from '../al-leave-compare.js';
import { getBaseShift } from '../roster-data.js';
import { isBankHoliday } from '../special-days.js';
import { parseISODate, isSunday } from '../date-format.js';
import { manualOverrideId } from '../override-id.js';
import { SUNDAY_FORBIDDEN_TYPES, LEGACY_OVERRIDE_TYPES, nextReplacedType } from '../override-utils.js';
import { TYPES } from '../admin-shift-types.js';
import { consumesEntitlement, alPosition } from '../al-entitlement.js';
import { winnersByDate } from '../override-utils.js';
import { LEAVE_FILE_MAX_AGE_DAYS } from '../al-leave-file.js';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const YEAR = 2026;
const FIRST = '2026-01-01';
const LAST = '2027-01-31';
const TODAY = '2026-11-14';
const ADMIN = 'A. Clerkson';
/** The id of the Save under test, which every one of its records carries; and another Save's. */
const UP = 'SaveUnderTest0000001';
const OTHER_UP = 'AnEarlierSave0000002';

/** @type {any} */ const CEA = { name: 'A. Example', role: 'CEA', rosterType: 'main', currentWeek: 1 };
/** @type {any} */ const CES = { name: 'B. Example', role: 'CES', rosterType: 'ces', currentWeek: 1 };

const DAY = 86_400_000;
/** @param {string} d @param {number} n */
const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** @param {any} m @param {string} d */
const pat = (m, d) => getBaseShift(m, parseISODate(d));
const timed = (/** @type {string} */ s) => /^\d\d:\d\d-\d\d:\d\d$/.test(s);
const resting = (/** @type {string} */ s) => s === 'RD' || s === 'OFF';
const ordinary = (/** @type {string} */ d) => !isSunday(d) && !/-12-2[56]$/.test(d) && !isBankHoliday(parseISODate(d));
/** @param {any} m @param {string} from @param {(s: string) => boolean} want @param {string[]} [not] */
function find(m, from, want, not = []) {
    for (let d = from, i = 0; i < 400; d = plus(d, 1), i++) if (ordinary(d) && !not.includes(d) && want(pat(m, d))) return d;
    throw new Error(`no such day for ${m.name} from ${from}`);
}

let clock = 1_770_000_000;
let ids = 0;
/** A Firestore-shaped override with an id. Each newer than the last. @param {any} m @param {string} date @param {string} type @param {string} value @param {Record<string, any>} [extra] */
function rec(m, date, type, value, extra = {}) {
    return { id: `r${++ids}`, memberName: m.name, date, type, value, note: '', source: 'manual', changedBy: 'C. Manager',
        createdAt: { seconds: clock++ }, ...extra };
}
/** @param {any} m @param {string} d @param {Record<string, any>} [extra] */
const AL = (m, d, extra = {}) => rec(m, d, 'annual_leave', 'AL', extra);
/** @param {any} m @param {string} date @param {Record<string, any>} [extra] */
const leave = (m, date, extra = {}) => ({ name: m.name, date, kind: 'leave', foundIn: 'grid', countedBySheet: true, ...extra });
/** @param {any} m */
function sheetPerson(m) {
    const printed = { carriedForward: 0, allowance: 32, used: 0, columnE: 0, remaining: 32 };
    return { name: m.name, grade: m.role === 'CES' ? 'CES' : 'CEA',
        sheetRows: [{ row: 10, spelt: 'Example . X', grade: 'CEA', used: true, printed }],
        columnE: { datedDays: 0, joinerReduction: 0, lump: 0, unexplained: 0 }, corrected: { remaining: 32, because: [] } };
}
/** When the clerks saved the copy: by default after every record `rec` makes, so a shift or an absence is one the
 *  sheet could know of and is asked about (al-leave-compare.js → `newerRecord`). Pass null for a copy of unknown age.
 *  @param {any} m @param {any[]} days @param {any[]} [records] @param {string|null} [clerksLastSaved] */
const compare = (m, days, records = [], clerksLastSaved = CLERKS_SAVED) => comparePerson({ person: sheetPerson(m), days, member: m, records,
    year: YEAR, todayStr: TODAY, firstDate: FIRST, lastDate: LAST, clerksLastSaved });
/** When the clerks saved the copy under test: after every record `rec` makes, so each is old enough to remove. */
const CLERKS_SAVED = '2026-11-06T10:00:00Z';
/** @param {any} p @param {string} date */
const stateOf = (p, date) => p.days.find((/** @type {any} */ d) => d.date === date)?.state;
/** Plan one person, confirmed, as the admin. @param {any} person @param {any[]} records @param {Record<string, any>} [o] */
const plan = (person, records, o = {}) => planPerson({ person, records, confirmed: true, changedBy: ADMIN, ...o });

// The dates every test works from, found once from the patterns.
const WORK = find(CEA, '2026-03-02', timed);
const WORK2 = find(CEA, plus(WORK, 1), timed);
const REST = find(CEA, '2026-03-02', resting);
const REST2 = find(CEA, plus(REST, 1), resting);
const NEXT_JAN_WORK = find(CEA, '2027-01-04', timed);

test('the premises: the found days are what their names say, and the lists agree with the comparison', () => {
    assert.ok(timed(pat(CEA, WORK)) && timed(pat(CEA, WORK2)) && timed(pat(CEA, NEXT_JAN_WORK)));
    assert.ok(resting(pat(CEA, REST)) && resting(pat(CEA, REST2)));
    assert.ok(NEXT_JAN_WORK.startsWith('2027-01-'));
    for (const s of HELD_STATES) assert.ok(DAY_STATES.includes(s), `${s} is a comparison state`);
    assert.deepEqual([...ANSWERS], ['swapped', 'free']);
    assert.deepEqual([...SHIFT_ANSWERS], ['leave', 'shift']);
    assert.deepEqual([...ABSENCE_ANSWERS], ['leave', 'absence']);
    assert.deepEqual([...REPLACED_ANSWERS], ['remove', 'keep']);
});

describe('what a Save writes, day by day', () => {
    test('not-in-app: leave added at the fixed id, as the Admin leave card writes it — for a confirmed person only', () => {
        const person = compare(CEA, [leave(CEA, WORK)]);
        assert.equal(stateOf(person, WORK), 'not-in-app');
        const p = plan(person, []);
        assert.equal(p.writes.length, 1);
        const w = p.writes[0];
        assert.equal(w.kind, 'add');
        assert.equal(w.fixedId, manualOverrideId(CEA.name, WORK));
        assert.equal(w.shown, null, 'nothing was there, so the fixed id must hold nothing when it is written');
        assert.deepEqual(w.replaces, []);
        assert.deepEqual(w.fields, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '',
            source: 'manual', changedBy: ADMIN, replacedType: null, leaveYear: null });
        const waiting = planPerson({ person, records: [], confirmed: false, changedBy: ADMIN });
        assert.deepEqual(waiting.writes, [], 'nothing is written for a person whose row is not confirmed');
        // And UNSAID is unconfirmed (break-it report, 25 Dec 2026): with the default flipped, every test passed, because
        // each one says the flag. A caller that forgets it must write nothing.
        const unsaid = planPerson({ person, records: [], changedBy: ADMIN });
        assert.deepEqual([unsaid.confirmed, unsaid.writes, unsaid.allowance], [false, [], null]);
    });

    test('rest-day: asked, never defaulted — unanswered and "free" write nothing, "swapped" adds leave that costs a day', () => {
        const person = compare(CEA, [leave(CEA, REST), leave(CEA, REST2)]);
        assert.equal(stateOf(person, REST), 'rest-day');
        assert.deepEqual(questionsFor(person), [REST, REST2]);
        const none = plan(person, []);
        assert.deepEqual(none.writes, []);
        assert.deepEqual(none.unanswered, [REST, REST2]);
        const answered = plan(person, [], { answers: new Map([[REST, 'free'], [REST2, 'swapped']]) });
        assert.deepEqual(answered.leftFree, [REST], 'a free rest day is named, never written');
        assert.deepEqual(answered.unanswered, []);
        assert.equal(answered.writes.length, 1);
        const w = answered.writes[0];
        assert.equal(w.kind, 'add-swapped');
        assert.equal(w.date, REST2);
        assert.equal(w.fields.replacedType, 'shift', 'the swap is recorded, so the day costs leave');
        // And the app agrees once it is written: the day costs a day of leave.
        const after = recordsAfter([], answered);
        assert.equal(consumesEntitlement(CEA, REST2, winnersByDate(after, CEA.name)), true);
        assert.equal(stateOf(compare(CEA, [leave(CEA, REST2)], after), REST2), 'match');
    });

    test('"free" over a day that already holds leave is named apart: the leave stays, costing nothing (audit, 16 Dec 2026)', () => {
        const stored = AL(CEA, REST, { id: manualOverrideId(CEA.name, REST) });
        const person = compare(CEA, [leave(CEA, REST), leave(CEA, REST2)], [stored]);
        assert.deepEqual([stateOf(person, REST), stateOf(person, REST2)], ['free-in-app', 'rest-day'], 'premise');
        const p = plan(person, [stored], { answers: new Map([[REST, 'free'], [REST2, 'free']]) });
        assert.deepEqual(p.leftFree, [REST, REST2]);
        assert.deepEqual(p.leftFreeHeld, [REST], 'only the day that holds leave');
        assert.deepEqual(p.writes, []);
    });

    test('free-in-app: "swapped" rewrites the stored leave with the swap recorded; the stored record is what must still be there', () => {
        const stored = AL(CEA, REST, { id: manualOverrideId(CEA.name, REST) });
        const person = compare(CEA, [leave(CEA, REST)], [stored]);
        assert.equal(stateOf(person, REST), 'free-in-app');
        assert.deepEqual(questionsFor(person), [REST], 'Admin would ask about leave on a rest day with nothing to say it was swapped');
        const p = plan(person, [stored], { answers: new Map([[REST, 'swapped']]) });
        assert.equal(p.writes.length, 1);
        const w = p.writes[0];
        assert.equal(w.kind, 'swap');
        assert.equal(w.shown, stored, 'the record at the fixed id is overwritten, so the check requires it unchanged');
        assert.deepEqual(w.replaces, []);
        assert.equal(w.fields.replacedType, 'shift');
        assert.equal(stateOf(compare(CEA, [leave(CEA, REST)], recordsAfter([stored], p)), REST), 'match');
    });

    test('a stored day on an older id: the winner is replaced, with every manual copy of the day — never an import that lost', () => {
        const legacy = AL(CEA, REST, { id: 'legacy-random' });
        const olderCopy = AL(CEA, REST, { id: 'older-manual', createdAt: { seconds: 1 } });
        const importLost = rec(CEA, REST, 'shift', '06:00-14:00', { id: 'an-import', source: 'roster_import' });
        const other = AL(CES, REST, { id: 'someone-else' });
        const records = [olderCopy, importLost, legacy, other];
        const person = compare(CEA, [leave(CEA, REST)], records);
        assert.equal(stateOf(person, REST), 'free-in-app', 'premise: the newest manual leave wins the day');
        const w = plan(person, records, { answers: new Map([[REST, 'swapped']]) }).writes[0];
        assert.equal(w.shown, legacy, 'nothing at the fixed id, so what must still be there is the winner');
        assert.deepEqual(w.replaces.map(r => r.id).sort(), ['legacy-random', 'older-manual']);
        assert.equal(writesFor(w), 3, 'its record and a delete for each record it replaces');
    });

    test('an older record AT the fixed id, beneath a newer winner, is the one the check compares there — and the winner goes', () => {
        const atFixed = AL(CEA, REST, { id: manualOverrideId(CEA.name, REST), createdAt: { seconds: 2 } });
        const newer = AL(CEA, REST, { id: 'newer-random' });
        const records = [atFixed, newer];
        const person = compare(CEA, [leave(CEA, REST)], records);
        assert.equal(stateOf(person, REST), 'free-in-app', 'premise: the newer record wins the day');
        const w = plan(person, records, { answers: new Map([[REST, 'swapped']]) }).writes[0];
        assert.equal(w.shown, atFixed, 'the fixed id is overwritten, so it must still hold what was loaded there');
        assert.deepEqual(w.replaces.map(r => r.id), ['newer-random']);
    });

    test('leave the app records as free for a reason of its own is never asked about, and nothing is written', () => {
        // Leave over RDW on a rest day is free, and settled by its record (owner, 10 Nov 2026).
        const overRdw = AL(CEA, REST, { replacedType: 'rdw' });
        const person = compare(CEA, [leave(CEA, REST)], [overRdw]);
        assert.equal(stateOf(person, REST), 'free-in-app');
        assert.deepEqual(questionsFor(person), []);
        const p = plan(person, [overRdw], { answers: new Map([[REST, 'swapped']]) });
        assert.deepEqual(p.writes, [], 'an answer to a question nobody asked writes nothing');
        assert.deepEqual(p.unanswered, []);
    });

    test('nothing else is ever written: agreement, a shift, an unanswered absence, a correction or work recorded there', () => {
        const days = [WORK, WORK2, REST, REST2].map(d => leave(CEA, d));
        const records = [AL(CEA, WORK), rec(CEA, WORK2, 'sick', 'SICK'), rec(CEA, REST, 'rdw', '06:00-14:00'),
            rec(CEA, REST2, 'other', 'TRG')];
        const person = compare(CEA, days, records);
        assert.deepEqual([WORK, WORK2, REST, REST2].map(d => stateOf(person, d)), ['match', 'differs', 'worked', 'worked']);
        const p = plan(person, records, { answers: new Map([[REST, 'swapped'], [REST2, 'swapped']]) });
        assert.deepEqual(p.writes, []);
        assert.deepEqual(p.unanswered, [WORK2], 'the absence is asked about (below), and unanswered writes nothing');
    });

    test('a next-January day the sheet charges to this year is added with the leave year the sheet gives it', () => {
        const person = compare(CEA, [leave(CEA, NEXT_JAN_WORK, { leaveYear: YEAR })]);
        assert.equal(stateOf(person, NEXT_JAN_WORK), 'not-in-app');
        const w = plan(person, [], { leaveYears: new Map([[NEXT_JAN_WORK, YEAR]]) }).writes[0];
        assert.equal(w.fields.leaveYear, YEAR);
        // A year the rules would refuse is never sent: only January, and only the year before.
        const bad = plan(person, [], { leaveYears: new Map([[NEXT_JAN_WORK, YEAR - 1]]) }).writes[0];
        assert.equal(bad.fields.leaveYear, null);
        const own = plan(compare(CEA, [leave(CEA, WORK)]), [], { leaveYears: new Map([[WORK, YEAR - 1]]) }).writes[0];
        assert.equal(own.fields.leaveYear, null, 'a day outside January carries no leave year');
    });

    test('a rewrite keeps the year a stored January day already comes out of', () => {
        const restJan = find(CEA, '2027-01-04', resting);
        const stored = AL(CEA, restJan, { leaveYear: YEAR });
        const person = compare(CEA, [leave(CEA, restJan, { leaveYear: YEAR })], [stored]);
        assert.equal(stateOf(person, restJan), 'free-in-app');
        const w = plan(person, [stored], { answers: new Map([[restJan, 'swapped']]) }).writes[0];
        assert.equal(w.fields.leaveYear, YEAR);
        // …and one charged to its OWN year stays there, though the sheet lists the day under this year, as the page
        // passes for every day (break-it report, 25 Dec 2026: with a rewrite taking the file's year, nothing failed).
        // A rewrite records the swap and nothing else; moving a day between years is the admin's choice (`januaryDays`).
        const own = AL(CEA, restJan);
        const ownPerson = compare(CEA, [leave(CEA, restJan, { leaveYear: YEAR })], [own]);
        assert.equal(stateOf(ownPerson, restJan), 'free-in-app', 'premise');
        const rewrite = plan(ownPerson, [own], { answers: new Map([[restJan, 'swapped']]), leaveYears: new Map([[restJan, YEAR]]) }).writes[0];
        assert.deepEqual([rewrite.kind, rewrite.fields.leaveYear], ['swap', null]);
    });
});

describe('what a Save removes (owner, 29 Nov 2026: the workbook is the highest authority)', () => {
    test('leave the sheet lacks is removed for a confirmed person — every leave record of the day, and only those', () => {
        const manual = AL(CEA, WORK, { id: manualOverrideId(CEA.name, WORK) });
        const week = AL(CEA, WORK, { id: 'roster-week-copy', source: 'roster_import' });
        const person = compare(CEA, [], [manual, week], CLERKS_SAVED);
        assert.deepEqual(person.appOnly.map((/** @type {any} */ a) => [a.date, a.removal]), [[WORK, 'remove']]);
        const p = plan(person, [manual, week]);
        assert.deepEqual(p.removing, [WORK]);
        assert.equal(p.writes.length, 1);
        const w = p.writes[0];
        assert.equal(w.kind, 'remove');
        assert.equal(w.fixedId, manualOverrideId(CEA.name, WORK));
        assert.equal(w.fields, null, 'a removal writes nothing');
        assert.deepEqual(w.replaces.map(r => r.id).sort(), ['roster-week-copy', manualOverrideId(CEA.name, WORK)].sort());
        assert.equal(writesFor(w), 2, 'a delete for each record, and no write of its own');
        assert.deepEqual(saveTotals([p]), { days: 1, people: 1, added: 0, swapped: 0, overAbsence: 0, overShift: 0, rewritten: 0, removed: 1, allowances: 0 });
        assert.deepEqual(recordsAfter([manual, week], p), [], 'nothing of the day is left after it');
    });

    test('unconfirmed, the day is named and nothing is written; a kept verdict is neither', () => {
        const old = AL(CEA, WORK);
        const waiting = planPerson({ person: compare(CEA, [], [old], CLERKS_SAVED), records: [old], confirmed: false, changedBy: ADMIN });
        assert.deepEqual([waiting.removing, waiting.writes], [[WORK], []]);
        // With no clerks' time the copy's age is unknown, so the day is "newer": kept.
        const unknown = plan(compare(CEA, [], [old], null), [old]);
        assert.deepEqual([unknown.removing, unknown.writes], [[], []]);
        const swapped = AL(CEA, WORK2, { replacedType: 'shift' });
        const flagged = plan(compare(CEA, [], [swapped], CLERKS_SAVED), [swapped]);
        assert.deepEqual([flagged.removing, flagged.writes], [[], []]);
    });

    test('a removal has landed once every record it deletes is gone — and is logged as removed, never as added', () => {
        const old = AL(CEA, WORK, { id: manualOverrideId(CEA.name, WORK) });
        const p = plan(compare(CEA, [], [old], CLERKS_SAVED), [old]);
        const gone = new Map([[CEA.name, []]]);
        const attempted = new Map([[CEA.name, [WORK]]]);
        assert.deepEqual([...landedWrites({ plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP, attempted })], [[CEA.name, [WORK]]]);
        const still = new Map([[CEA.name, [old]]]);
        assert.deepEqual([...landedWrites({ plans: [p], recordsByName: still, savedBy: ADMIN, uploadId: UP, attempted })], []);
        const lists = logLists({ after: [compare(CEA, [], [], CLERKS_SAVED)], plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP, attempted });
        assert.deepEqual([lists.added, lists.removed], [[], [dayKey(CEA.name, WORK)]]);
        assert.deepEqual(landedWrites({ plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP, attempted,
            exclude: new Map([[CEA.name, [WORK]]]) }).size, 0, 'a day the Save was refused on is never its own');
    });

    test('A REMOVAL NEVER SENT IS NEVER LOGGED: its rows gone by another hand — leave cancelled in Admin — are not the Save’s (30 Nov 2026)', () => {
        const old = AL(CEA, WORK, { id: manualOverrideId(CEA.name, WORK) });
        const other = AL(CEA, WORK2, { id: manualOverrideId(CEA.name, WORK2) });
        const p = plan(compare(CEA, [], [old, other], CLERKS_SAVED), [old, other]);
        assert.deepEqual(p.writes.map(w => [w.kind, w.date]), [['remove', WORK], ['remove', WORK2]], 'premise: two removals');
        const gone = new Map([[CEA.name, []]]);
        // Only WORK's part was sent — the Save stopped before WORK2's — and a manager deleted WORK2 in Admin meanwhile.
        const attempted = new Map([[CEA.name, [WORK]]]);
        assert.deepEqual([...landedWrites({ plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP, attempted })], [[CEA.name, [WORK]]]);
        const lists = logLists({ after: [compare(CEA, [], [], CLERKS_SAVED)], plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP, attempted });
        assert.deepEqual(lists.removed, [dayKey(CEA.name, WORK)], 'so the Undo can never put the cancelled leave back');
        assert.equal(landedWrites({ plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP }).size, 0,
            'with nothing said to be sent, no removal has landed: the side to be wrong on');
    });

    // Review, 30 Nov 2026: a refused part is in `attempted` whole, but the refusal names only the days that changed.
    // A removal there that had NOT changed — so nothing of the part was written — whose leave a manager cancelled
    // before the read-back was counted as landed and logged as the Save's, and its Undo would put the leave back.
    test('A REFUSED PART’S OTHER REMOVALS ARE THE SAVE’S ONLY WHERE A RECORD OF THAT PART SHOWS IT COMMITTED', () => {
        const ADD = find(CEA, plus(WORK2, 1), timed);
        const old = AL(CEA, WORK, { id: manualOverrideId(CEA.name, WORK) });
        const other = AL(CEA, WORK2, { id: manualOverrideId(CEA.name, WORK2) });
        const p = plan(compare(CEA, [leave(CEA, ADD)], [old, other], CLERKS_SAVED), [old, other]);
        assert.deepEqual(p.writes.map(w => [w.kind, w.date]).sort(), [['add', ADD], ['remove', WORK], ['remove', WORK2]].sort(), 'premise');
        assert.equal(saveParts(p.writes).length, 1, 'premise: one part, one transaction');
        // The whole part was tried and refused on WORK; WORK2 had not changed, so nothing of the part was written —
        // and then a manager cancelled WORK2's leave in Admin before the Save read the records back.
        const attempted = new Map([[CEA.name, p.writes.map(w => w.date)]]);
        const exclude = new Map([[CEA.name, [WORK]]]);
        const cancelled = new Map([[CEA.name, [old]]]);
        const args = { plans: [p], savedBy: ADMIN, uploadId: UP, attempted, exclude };
        assert.equal(landedWrites({ ...args, recordsByName: cancelled }).size, 0, 'nothing of a refused part is the Save’s on no evidence');
        const lists = logLists({ after: [compare(CEA, [leave(CEA, ADD)], [old], CLERKS_SAVED)], ...args, recordsByName: cancelled });
        assert.deepEqual(lists.removed, [], 'so its Undo can never put the cancelled leave back');
        // A part refused on a RE-RUN may have committed on the attempt whose answer was lost: the add's record still
        // carries this Save's id, so the part landed whole and its removal of WORK2 is the Save's own.
        const add = /** @type {any} */ (p.writes.find(w => w.kind === 'add'));
        const marked = { id: add.fixedId, ...add.fields, createdAt: { seconds: clock++ }, uploadId: UP };
        const landed = new Map([[CEA.name, [old, marked]]]);
        const sorted = (/** @type {Map<string, string[]>} */ m) => [...m].map(([n, ds]) => [n, [...ds].sort()]);
        assert.deepEqual(sorted(landedWrites({ ...args, recordsByName: landed })), [[CEA.name, [ADD, WORK2].sort()]]);
        // A record carrying ANOTHER Save's id, or none, is no evidence.
        for (const r of [{ ...marked, uploadId: OTHER_UP }, { ...marked, uploadId: undefined }]) {
            assert.deepEqual(landedWrites({ ...args, kinds: ['remove'], recordsByName: new Map([[CEA.name, [old, r]]]) }).size, 0);
        }
        // Removals alone leave nothing to mark: refused, none of them is claimed, as the side to be wrong on.
        const third = AL(CEA, ADD, { id: manualOverrideId(CEA.name, ADD) });
        const removals = plan(compare(CEA, [], [old, other, third], CLERKS_SAVED), [old, other, third]);
        assert.deepEqual(removals.writes.map(w => w.kind), ['remove', 'remove', 'remove'], 'premise');
        assert.equal(landedWrites({ plans: [removals], recordsByName: cancelled, savedBy: ADMIN, uploadId: UP, exclude,
            attempted: new Map([[CEA.name, removals.writes.map(w => w.date)]]) }).size, 0);
        // A part that COMMITTED is judged as before: a removal sent whose rows are gone landed (the test above).
        assert.deepEqual(sorted(landedWrites({ ...args, exclude: undefined, recordsByName: new Map([[CEA.name, [marked]]]) })),
            [[CEA.name, [ADD, WORK, WORK2].sort()]]);
    });

    // Review, 1 Dec 2026: a part a STOP cut off (offline, unconfirmed, failed) is in `attempted` whole, and was not in
    // `exclude`, so a removal of it whose leave a manager cancelled before a later read was logged as the Save's —
    // and its Undo put the cancelled leave back. It is in doubt exactly as a refused part is (`unconfirmed`).
    test('A PART A STOP CUT OFF: ITS REMOVALS ARE THE SAVE’S ONLY WHERE A RECORD OF THAT PART SHOWS IT COMMITTED', () => {
        const ADD = find(CEA, plus(WORK2, 1), timed);
        const old = AL(CEA, WORK, { id: manualOverrideId(CEA.name, WORK) });
        const other = AL(CEA, WORK2, { id: manualOverrideId(CEA.name, WORK2) });
        const p = plan(compare(CEA, [leave(CEA, ADD)], [old, other], CLERKS_SAVED), [old, other]);
        assert.equal(saveParts(p.writes).length, 1, 'premise: one part, one transaction');
        const attempted = new Map([[CEA.name, p.writes.map(w => w.date)]]);
        const unconfirmed = new Map([[CEA.name, p.writes.map(w => w.date)]]);
        const args = { plans: [p], savedBy: ADMIN, uploadId: UP, attempted, unconfirmed };
        // The part never committed, and then BOTH leave days were cancelled in Admin before the read.
        const gone = new Map([[CEA.name, []]]);
        assert.equal(landedWrites({ ...args, recordsByName: gone }).size, 0, 'nothing of a stopped part is the Save’s on no evidence');
        const lists = logLists({ after: [compare(CEA, [leave(CEA, ADD)], [], CLERKS_SAVED)], ...args, recordsByName: gone });
        assert.deepEqual(lists.removed, [], 'so its Undo can never put the cancelled leave back');
        // The part DID commit, its answer lost: the add's record carries this Save's id, so the removals are its own.
        const add = /** @type {any} */ (p.writes.find(w => w.kind === 'add'));
        const marked = { id: add.fixedId, ...add.fields, createdAt: { seconds: clock++ }, uploadId: UP };
        const sorted = (/** @type {Map<string, string[]>} */ m) => [...m].map(([n, ds]) => [n, [...ds].sort()]);
        assert.deepEqual(sorted(landedWrites({ ...args, recordsByName: new Map([[CEA.name, [marked]]]) })), [[CEA.name, [ADD, WORK, WORK2].sort()]]);
        // Unlike a refusal, a stop never excludes the part's adds: each still proves itself by its own mark.
        assert.deepEqual(sorted(landedWrites({ ...args, kinds: ['add'], recordsByName: new Map([[CEA.name, [marked]]]) })), [[CEA.name, [ADD]]]);
        // Another person's stopped part is no doubt on this one.
        assert.deepEqual(sorted(landedWrites({ ...args, unconfirmed: new Map([['Somebody Else', [WORK]]]), recordsByName: gone })),
            [[CEA.name, [WORK, WORK2].sort()]]);
    });

    // Review, 30 Nov 2026: the receipt counted the people the days were saved for AND the people whose allowance
    // was set, so one person's days and another's allowance read "Saved 3 days for 2 people".
    test('the receipt’s days are counted for the people they were saved for — never for an allowance alone', () => {
        const plans = /** @type {any[]} */ ([
            { name: CEA.name, writes: [{ kind: 'add', date: WORK }, { kind: 'add', date: WORK2 }, { kind: 'remove', date: REST }], allowance: null },
            { name: CES.name, writes: [], allowance: { year: YEAR, next: 34, app: 32 } },
        ]);
        const saved = new Map([[CEA.name, [WORK, WORK2, REST]]]);
        assert.deepEqual(savedCounts({ plans, saved }), { days: 3, people: 1, removed: 1 });
        assert.equal(receiptWords({ ...savedCounts({ plans, saved }), refused: new Map() })[0], 'Saved 3 days for 1 person, 1 of them removed.');
        assert.deepEqual(savedCounts({ plans, saved: new Map([[CEA.name, []]]) }), { days: 0, people: 0, removed: 0 }, 'no day, no person');
        assert.deepEqual(savedCounts({ plans, saved: new Map([[CEA.name, [WORK]], [CES.name, ['2026-04-01']]]) }), { days: 2, people: 2, removed: 0 });
    });

    test('a Save that only removed leave is the one its Undo is offered for', () => {
        const log = { year: YEAR, fileDigest: 'sha256:' + 'a'.repeat(64), workbookSha256: 'b'.repeat(64), clerksLastSaved: CLERKS_SAVED,
            lastSavedByClerk: true, savedAt: { seconds: 100 }, savedBy: ADMIN, appVersion: '27.47', inLine: ['x|2026-01-02'], added: [],
            removed: [dayKey(CEA.name, WORK)], writesMarked: true };
        const file = { year: YEAR, digest: 'sha256:' + 'c'.repeat(64), source: { sha256: 'd'.repeat(64), clerksLastSaved: CLERKS_SAVED } };
        assert.equal(judgeUploads({ logs: [/** @type {any} */ (log)], file }).undoable, log);
        assert.equal(changedDays(log), 1);
        assert.equal(judgeUploads({ logs: [/** @type {any} */ ({ ...log, removed: [] })], file }).undoable, null,
            'one that changed nothing has nothing to undo');
    });
});

describe('the two guards no comparison state stands in for', () => {
    /** A day built by hand: no honest comparison produces leave to add on a Sunday or at Christmas. */
    const handMade = (/** @type {string} */ date, /** @type {string} */ state = 'not-in-app') => ({ name: CEA.name, days: [
        { date, kind: 'leave', foundIn: 'grid', countedBySheet: true, state, swapQuestion: state === 'rest-day',
          absenceQuestion: state === 'differs', app: null, pattern: '', drawn: { shift: '', rdwTime: '', fromPattern: true, type: null }, appYear: null }] });

    test('never on a Sunday — the seventh layer of the Sunday rule, read from the one list', () => {
        assert.ok(SUNDAY_FORBIDDEN_TYPES.includes('annual_leave'), 'premise: leave is forbidden on a Sunday');
        const sunday = '2026-03-01';
        assert.ok(isSunday(sunday));
        assert.equal(writableDate(sunday), false);
        for (const state of ['not-in-app', 'rest-day', 'differs']) {
            const p = plan(/** @type {any} */ (handMade(sunday, state)), [], { answers: new Map([[sunday, state === 'differs' ? 'leave' : 'swapped']]) });
            assert.deepEqual(p.writes, [], `nothing written on a Sunday from ${state}`);
            assert.deepEqual(p.questions, [], 'and nothing asked');
        }
    });

    test('never on Christmas Day or Boxing Day', () => {
        for (const date of ['2026-12-25', '2026-12-26']) {
            assert.equal(writableDate(date), false);
            assert.deepEqual(plan(/** @type {any} */ (handMade(date)), []).writes, []);
            const overAbsence = plan(/** @type {any} */ (handMade(date, 'differs')), [], { answers: new Map([[date, 'leave']]) });
            assert.deepEqual([overAbsence.writes, overAbsence.questions], [[], []], 'nor leave over an absence there, nor a question');
        }
        assert.equal(writableDate('2026-12-24'), true, 'Christmas Eve is an ordinary day');
    });
});

describe('sheet leave over an absence: asked "was it leave?" (owner, 29 Nov 2026)', () => {
    test('asked, never defaulted: unanswered and "absence" write nothing, "leave" writes leave over it exactly as an add', () => {
        const absent = rec(CEA, WORK, 'sick', 'SICK', { id: manualOverrideId(CEA.name, WORK) });
        const person = compare(CEA, [leave(CEA, WORK)], [absent]);
        assert.equal(stateOf(person, WORK), 'differs', 'still a difference: its chip and count are as before');
        assert.deepEqual(questionsFor(person), [WORK]);
        const none = plan(person, [absent]);
        assert.deepEqual([none.writes, none.unanswered, none.keptAbsence], [[], [WORK], []]);
        const kept = plan(person, [absent], { answers: new Map([[WORK, 'absence']]) });
        assert.deepEqual([kept.writes, kept.unanswered, kept.keptAbsence], [[], [], [WORK]], 'named on the receipt, written nowhere');
        const restAnswer = plan(person, [absent], { answers: new Map([[WORK, 'swapped']]) });
        assert.deepEqual([restAnswer.writes, restAnswer.unanswered], [[], [WORK]], 'a rest day’s answer is not this question’s');
        const p = plan(person, [absent], { answers: new Map([[WORK, 'leave']]) });
        assert.equal(p.writes.length, 1);
        const w = p.writes[0];
        assert.deepEqual([w.kind, w.fixedId, w.shown, w.replaces], ['add-over-absence', manualOverrideId(CEA.name, WORK), absent, []],
            'overwrites the absence at the fixed id, which the checked commit requires to be there still');
        assert.deepEqual(w.fields, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '', source: 'manual',
            changedBy: ADMIN, replacedType: 'sick', leaveYear: null }, 'as Admin’s leave card writes leave over an absence');
        assert.equal(stateOf(compare(CEA, [leave(CEA, WORK)], recordsAfter([absent], p)), WORK), 'match', 'so it costs a day, as Admin’s would');
        assert.deepEqual(planPerson({ person, records: [absent], answers: new Map([[WORK, 'leave']]), confirmed: false, changedBy: ADMIN }).writes, [],
            'nothing for a person not confirmed');
    });

    test('a swapped shift under the absence is carried through, and the copy the absence won from is replaced with it', () => {
        // An absence recorded over a swapped-in shift on a rest day is DRAWN (it took contracted work), so it is asked.
        const older = rec(CEA, REST, 'sick', 'SICK', { replacedType: 'shift', source: 'roster_import' });
        const absent = rec(CEA, REST, 'sick', 'SICK', { replacedType: 'shift' });
        const person = compare(CEA, [leave(CEA, REST)], [older, absent]);
        assert.deepEqual([stateOf(person, REST), questionsFor(person)], ['differs', [REST]]);
        const w = plan(person, [older, absent], { answers: new Map([[REST, 'leave']]) }).writes[0];
        assert.equal(w.kind, 'add-over-absence');
        assert.equal(w.fields?.replacedType, 'shift', 'the swap underneath is kept, so the leave costs a day');
        assert.deepEqual([w.shown, w.replaces], [absent, [absent]], 'the winner, at a random id, is deleted; the import copy under a manual one stays');
    });

    // Audit of v31.01: an absence that had itself replaced a recorded rest day gave leave that cost nothing, though the
    // answer says "uses a leave day", and the next check showed the day as free with no question to put it right.
    test('"Yes, leave — uses a leave day" always uses one, whatever the absence had replaced (owner, 25 Dec 2026)', () => {
        let asked = 0; const wouldBeFree = [];
        for (const date of [WORK, REST]) for (const under of [null, ...Object.keys(TYPES), ...LEGACY_OVERRIDE_TYPES]) {
            const what = `an absence over ${under ?? 'nothing'} on a rostered ${pat(CEA, date)}`;
            const absent = rec(CEA, date, 'sick', 'SICK', { id: manualOverrideId(CEA.name, date), ...(under ? { replacedType: under } : {}) });
            const person = compare(CEA, [leave(CEA, date)], [absent]);
            if (!questionsFor(person).includes(date)) continue;   // the Calendar draws the rest day, not the absence
            asked++;
            const p = plan(person, [absent], { answers: new Map([[date, 'leave']]) }), after = recordsAfter([absent], p);
            assert.equal(consumesEntitlement(CEA, date, winnersByDate(after, CEA.name)), true, `${what}: the leave costs a day`);
            assert.equal(stateOf(compare(CEA, [leave(CEA, date)], after), date), 'match', `${what}: and the next check agrees with the sheet`);
            // What it replaced is carried as before wherever that already costs a day.
            const carried = nextReplacedType(absent, 'annual_leave');
            const costs = consumesEntitlement(CEA, date, new Map([[date, { type: 'annual_leave', value: 'AL', replacedType: carried }]]));
            assert.equal(p.writes[0].fields?.replacedType, costs ? carried : 'shift', what);
            // …and the log's Undo puts back the absence it wrote over, not one that had replaced a shift.
            const read = [{ id: p.writes[0].fixedId, ...p.writes[0].fields, uploadId: UP, createdAt: { seconds: 900 } }], recordsByName = new Map([[CEA.name, read]]);
            const lists = logLists({ after: [compare(CEA, [leave(CEA, date)], read)], plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP });
            const [back] = planUndo({ log: /** @type {any} */ ({ id: UP, savedBy: ADMIN, added: lists.added, fromAbsence: lists.fromAbsence }), recordsByName }).reabsence;
            assert.deepEqual([back.fields?.type, back.fields?.replacedType], ['sick', under === 'sick' ? null : under], what);
            if (!costs) wouldBeFree.push(`${pat(CEA, date) === 'RD' ? 'rest' : 'work'} ${under}`);
        }
        assert.ok(asked > Object.keys(TYPES).length, `premise: ${asked} of them are asked about`);
        // Only where that was the answer: leave moved to a new line (al-line-move-save.js) still carries what it lands on.
        const rest = rec(CEA, WORK, 'correction', 'RD');
        assert.equal(writeFor({ kind: 'add', name: CEA.name, date: WORK, mine: [rest], leaveYear: null, changedBy: ADMIN }).fields?.replacedType, 'correction');
        assert.deepEqual(wouldBeFree.sort(), ['rest other', 'rest spare_shift', 'work correction', 'work overtime', 'work rdw'], 'the days this rule is for');
    });

    test('never asked "was it leave?" over an absence: an absence drawn as the rest day, a correction (a shift has its own question, below)', () => {
        const records = [rec(CEA, REST, 'sick', 'SICK'), rec(CEA, REST2, 'correction', 'RD')];
        const person = compare(CEA, [REST, REST2].map(d => leave(CEA, d)), records);
        assert.deepEqual([REST, REST2].map(d => stateOf(person, d)), ['differs', 'differs']);
        const p = plan(person, records, { answers: new Map([[REST, 'leave'], [REST2, 'leave']]) });
        assert.deepEqual([p.questions, p.writes, p.unanswered], [[], [], []]);
    });

    test('logLists names the days written over an absence in fromAbsence — a part of added, by the same test', () => {
        const absent = rec(CEA, WORK, 'sick', 'SICK', { id: manualOverrideId(CEA.name, WORK) });
        const days = [leave(CEA, WORK), leave(CEA, WORK2)];
        const p = plan(compare(CEA, days, [absent]), [absent], { answers: new Map([[WORK, 'leave']]) });
        assert.deepEqual(p.writes.map(w => w.kind), ['add-over-absence', 'add']);
        const read = p.writes.map((w, i) => ({ id: w.fixedId, ...w.fields, uploadId: UP, createdAt: { seconds: 900 + i } }));
        const recordsByName = new Map([[CEA.name, read]]);
        const lists = logLists({ after: [compare(CEA, days, read)], plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP });
        assert.deepEqual(lists.added, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort());
        assert.deepEqual(lists.fromAbsence, [dayKey(CEA.name, WORK)]);
        // Rewritten since by anybody, the day is not the Save's, and is in neither list.
        const changed = [{ ...read[0], uploadId: undefined }, read[1]];
        const later = logLists({ after: [compare(CEA, days, changed)], plans: [p], recordsByName: new Map([[CEA.name, changed]]), savedBy: ADMIN, uploadId: UP });
        assert.deepEqual([later.added, later.fromAbsence], [[dayKey(CEA.name, WORK2)], []]);
        assert.deepEqual(saveTotals([p]), { days: 2, people: 1, added: 1, swapped: 0, overAbsence: 1, overShift: 0, rewritten: 0, removed: 0, allowances: 0 });
    });
});

describe('sheet leave over a shift: asked "was it leave?" (owner, 29 Nov 2026)', () => {
    /** A manager's shift at the day's fixed id, as Admin's Change a Shift writes one. @param {string} date @param {Record<string, any>} [o] */
    const shiftAt = (date, o = {}) => rec(CEA, date, 'shift', '06:20-14:20', { id: manualOverrideId(CEA.name, date), ...o });

    test('asked, never defaulted: unanswered and "shift" write nothing, "leave" writes leave over it as Admin’s leave card would', () => {
        const shift = shiftAt(WORK);
        const person = compare(CEA, [leave(CEA, WORK)], [shift]);
        const d = person.days[0];
        assert.deepEqual([d.state, d.shiftQuestion, d.absenceQuestion], ['differs', true, false], 'still a difference: its chip and count are as before');
        assert.equal(isShiftQuestion(d), true);
        assert.deepEqual(questionsFor(person), [WORK]);
        const none = plan(person, [shift]);
        assert.deepEqual([none.writes, none.unanswered, none.keptShift], [[], [WORK], []]);
        const kept = plan(person, [shift], { answers: new Map([[WORK, 'shift']]) });
        assert.deepEqual([kept.writes, kept.unanswered, kept.keptShift], [[], [], [WORK]], 'named on the receipt, written nowhere');
        for (const other of ['swapped', 'free', 'absence', 'remove', 'keep']) {
            const p = plan(person, [shift], { answers: new Map([[WORK, other]]) });
            assert.deepEqual([p.writes, p.unanswered], [[], [WORK]], `another question’s answer (${other}) is not this one’s`);
        }
        const p = plan(person, [shift], { answers: new Map([[WORK, 'leave']]) });
        assert.equal(p.writes.length, 1);
        const w = p.writes[0];
        assert.deepEqual([w.kind, w.fixedId, w.shown, w.replaces, w.shiftValue], ['add-over-shift', manualOverrideId(CEA.name, WORK), shift, [], '06:20-14:20'],
            'overwrites the shift at the fixed id, which the checked commit requires to be there still');
        assert.deepEqual(w.fields, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '', source: 'manual',
            changedBy: ADMIN, replacedType: 'shift', leaveYear: null }, 'replacedType shift, as Admin’s leave card writes leave over a shift');
        assert.equal(stateOf(compare(CEA, [leave(CEA, WORK)], recordsAfter([shift], p)), WORK), 'match', 'so it costs a day');
        assert.deepEqual(saveTotals([p]), { days: 1, people: 1, added: 0, swapped: 0, overAbsence: 0, overShift: 1, rewritten: 0, removed: 0, allowances: 0 });
        assert.deepEqual(planPerson({ person, records: [shift], answers: new Map([[WORK, 'leave']]), confirmed: false, changedBy: ADMIN }).writes, [],
            'nothing for a person not confirmed');
    });

    test('A DAY AN EARLIER SAVE BROUGHT INTO LINE, now a shift or an absence, was changed in the app since: never asked, never written (30 Nov 2026)', () => {
        const absentDay = find(CEA, plus(WORK2, 1), timed);
        const records = [shiftAt(WORK), rec(CEA, absentDay, 'sick', 'SICK', { id: manualOverrideId(CEA.name, absentDay) })];
        const person = compare(CEA, [leave(CEA, WORK), leave(CEA, absentDay)], records);
        assert.deepEqual(questionsFor(person), [WORK, absentDay].sort(), 'premise: both asked, unprotected');
        const protectedKeys = new Set([dayKey(CEA.name, WORK), dayKey(CEA.name, absentDay)]);
        assert.deepEqual(questionsFor(person, protectedKeys), []);
        const answers = new Map([[WORK, 'leave'], [absentDay, 'leave']]);
        const p = plan(person, records, { answers, protectedKeys });
        assert.deepEqual([p.writes, p.questions, p.unanswered, p.changedSince], [[], [], [], [WORK, absentDay].sort()],
            'not written whatever is answered, and named as changed since');
        assert.deepEqual(plan(person, records, { answers }).writes.map(w => w.kind).sort(), ['add-over-absence', 'add-over-shift'], 'unprotected, both write');
    });

    test('a swapped-in shift on a rest day is asked too, and the leave written over it costs a day', () => {
        const shift = shiftAt(REST);
        const person = compare(CEA, [leave(CEA, REST)], [shift]);
        assert.deepEqual([stateOf(person, REST), questionsFor(person)], ['differs', [REST]]);
        const p = plan(person, [shift], { answers: new Map([[REST, 'leave']]) });
        assert.equal(p.writes[0].fields?.replacedType, 'shift');
        assert.equal(stateOf(compare(CEA, [leave(CEA, REST)], recordsAfter([shift], p)), REST), 'match', 'a rest day over a swap costs a day');
    });

    test('a roster upload’s shift is asked in a week already worked — and stands under the leave — but never in a week not yet over', () => {
        const worked = rec(CEA, WORK, 'shift', '06:20-14:20', { id: 'roster-copy', source: 'roster_import' });
        const person = compare(CEA, [leave(CEA, WORK)], [worked]);
        assert.deepEqual(questionsFor(person), [WORK]);
        const w = plan(person, [worked], { answers: new Map([[WORK, 'leave']]) }).writes[0];
        assert.deepEqual([w.kind, w.shown, w.replaces, w.shiftValue], ['add-over-shift', worked, [], '06:20-14:20'],
            'the upload’s record is what must still be there, and is not deleted: the leave outranks it');
        // The week holding TODAY, and the next: the next upload of that week would put the shift back.
        const thisWeek = find(CEA, TODAY, timed);
        const notYet = rec(CEA, thisWeek, 'shift', '06:20-14:20', { source: 'roster_import' });
        const pending = compare(CEA, [leave(CEA, thisWeek)], [notYet]);
        assert.deepEqual([stateOf(pending, thisWeek), pending.days[0].shiftQuestion, questionsFor(pending)], ['differs', false, []]);
        // A manager's own shift that week is theirs, and is asked about.
        const manual = rec(CEA, thisWeek, 'shift', '06:20-14:20');
        assert.deepEqual(questionsFor(compare(CEA, [leave(CEA, thisWeek)], [manual])), [thisWeek]);
    });

    test('never asked: RDW, an Other day, a Spare turn, a shift that is not timed, a record of another type with times, or a shift on the pattern with no record', () => {
        const WORK3 = find(CEA, plus(WORK2, 1), timed);
        // The last is shaped by hand — Admin writes a correction as 'RD' — so the TYPE is what decides, not the times.
        const records = [rec(CEA, WORK, 'rdw', '06:00-14:00'), rec(CEA, WORK2, 'spare_shift', 'SPARE'),
            rec(CEA, REST, 'other', 'TRG'), rec(CEA, REST2, 'shift', 'SPARE'), rec(CEA, WORK3, 'correction', '06:00-14:00')];
        const dates = [WORK, WORK2, REST, REST2, WORK3];
        const person = compare(CEA, dates.map(d => leave(CEA, d)), records);
        assert.equal(stateOf(person, WORK3), 'differs', 'premise: the hand-shaped record is a difference');
        assert.deepEqual(dates.map(d => person.days.find((/** @type {any} */ x) => x.date === d)?.shiftQuestion), [false, false, false, false, false]);
        const p = plan(person, records, { answers: new Map(dates.map(d => [d, 'leave'])) });
        assert.deepEqual([p.questions, p.writes], [[], []]);
        // The pattern's own shift, nothing recorded: not a question, but a day the app is missing, added as before.
        const bare = compare(CEA, [leave(CEA, WORK)], []);
        assert.deepEqual([stateOf(bare, WORK), questionsFor(bare), plan(bare, []).writes.map(w => w.kind)], ['not-in-app', [], ['add']]);
    });

    test('never on a Sunday or at Christmas, from a hand-built day', () => {
        const sunday = (() => { for (let d = '2026-03-01'; ; d = plus(d, 1)) if (isSunday(d)) return d; })();
        for (const date of [sunday, '2026-12-25', '2026-12-26']) {
            const person = /** @type {any} */ ({ name: CEA.name, appOnly: [], days: [{ date, kind: 'leave', foundIn: 'grid', countedBySheet: true,
                state: 'differs', swapQuestion: false, absenceQuestion: false, shiftQuestion: true, app: null, pattern: '',
                drawn: { shift: '', rdwTime: '', fromPattern: false, type: 'shift' }, appYear: null }] });
            const p = plan(person, [rec(CEA, date, 'shift', '06:20-14:20')], { answers: new Map([[date, 'leave']]) });
            assert.deepEqual([p.writes, p.questions, p.unanswered], [[], [], []], date);
        }
    });

    test('logLists names the days written over a shift in fromShift, with the shift’s value — a part of added, by the same test', () => {
        const shift = shiftAt(WORK);
        const days = [leave(CEA, WORK), leave(CEA, WORK2)];
        const p = plan(compare(CEA, days, [shift]), [shift], { answers: new Map([[WORK, 'leave']]) });
        assert.deepEqual(p.writes.map(w => w.kind), ['add-over-shift', 'add']);
        const read = p.writes.map((w, i) => ({ id: w.fixedId, ...w.fields, uploadId: UP, createdAt: { seconds: 900 + i } }));
        const recordsByName = new Map([[CEA.name, read]]);
        const lists = logLists({ after: [compare(CEA, days, read)], plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP });
        assert.deepEqual(lists.added, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort());
        assert.deepEqual([lists.fromShift, lists.fromAbsence], [[`${dayKey(CEA.name, WORK)}|06:20-14:20`], []]);
        // Rewritten since by anybody, the day is not the Save's, and is in neither list; nor one it was refused on.
        const changed = [{ ...read[0], uploadId: undefined }, read[1]];
        const later = logLists({ after: [compare(CEA, days, changed)], plans: [p], recordsByName: new Map([[CEA.name, changed]]), savedBy: ADMIN, uploadId: UP });
        assert.deepEqual([later.added, later.fromShift], [[dayKey(CEA.name, WORK2)], []]);
        const refused = logLists({ after: [compare(CEA, days, read)], plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP, exclude: new Map([[CEA.name, [WORK]]]) });
        assert.deepEqual(refused.fromShift, []);
        const fields = /** @type {any} */ (logFields({ file: { year: YEAR, digest: 'sha256:' + 'e'.repeat(64), source: { sha256: 'f'.repeat(64),
            clerksLastSaved: CLERKS_SAVED } }, ...lists, savedBy: ADMIN, appVersion: '27.57' }));
        assert.deepEqual(fields.fromShift, [`${dayKey(CEA.name, WORK)}|06:20-14:20`], 'and the log carries it');
    });
});

describe('app-only leave over a swapped or changed day: asked "remove this leave?" (owner, 29 Nov 2026)', () => {
    /** CEA's leave on WORK that the sheet lacks, recorded over a shift (the manual record at the fixed id), with a
     *  past week's roster-upload copy under it that carries none. */
    const swappedLeave = () => {
        const manual = AL(CEA, WORK, { id: manualOverrideId(CEA.name, WORK), replacedType: 'shift' });
        const copy = AL(CEA, WORK, { id: 'roster-week-copy', source: 'roster_import' });
        return { records: [manual, copy], person: compare(CEA, [], [manual, copy], CLERKS_SAVED) };
    };

    test('asked, never defaulted: unanswered and "keep" write nothing, "remove" deletes every leave record of the day as a remove day', () => {
        const { records, person } = swappedLeave();
        assert.deepEqual(person.appOnly.map((/** @type {any} */ a) => [a.date, a.removal]), [[WORK, 'replaced']], 'premise: the verdict');
        assert.equal(isReplacedQuestion(person.appOnly[0]), true);
        assert.deepEqual(questionsFor(person), [WORK]);
        const none = plan(person, records);
        assert.deepEqual([none.writes, none.unanswered, none.removing, none.keptReplaced], [[], [WORK], [], []]);
        const kept = plan(person, records, { answers: new Map([[WORK, 'keep']]) });
        assert.deepEqual([kept.writes, kept.unanswered, kept.removing, kept.keptReplaced], [[], [], [], [WORK]], 'named on the receipt, written nowhere');
        for (const other of ['leave', 'swapped', 'absence', 'free']) {
            const p = plan(person, records, { answers: new Map([[WORK, other]]) });
            assert.deepEqual([p.writes, p.unanswered], [[], [WORK]], `another question’s answer (${other}) is not this one’s`);
        }
        const p = plan(person, records, { answers: new Map([[WORK, 'remove']]) });
        assert.deepEqual([p.removing, p.removingReplaced, p.unanswered], [[WORK], [WORK], []]);
        assert.equal(p.writes.length, 1);
        const w = p.writes[0];
        assert.deepEqual([w.kind, w.fixedId, w.fields, w.shown], ['remove', manualOverrideId(CEA.name, WORK), null, records[0]],
            'a removal, exactly as a remove day’s');
        assert.deepEqual(w.replaces.map(r => r.id).sort(), ['roster-week-copy', manualOverrideId(CEA.name, WORK)].sort(),
            'every leave record of the day goes with it, so the copy under it cannot surface as leave');
        assert.equal(w.replacedFrom, 'shift', 'what the winning leave row replaced, for the log');
        assert.deepEqual(saveTotals([p]), { days: 1, people: 1, added: 0, swapped: 0, overAbsence: 0, overShift: 0, rewritten: 0, removed: 1, allowances: 0 });
        assert.deepEqual(recordsAfter(records, p), [], 'nothing of the day is left after it');
        const waiting = planPerson({ person, records, answers: new Map([[WORK, 'remove']]), confirmed: false, changedBy: ADMIN });
        assert.deepEqual([waiting.writes, waiting.removing], [[], [WORK]], 'nothing for a person not confirmed');
    });

    test('what the log keeps is the WINNER’s replacedType: a copy under it that says otherwise is not what the day showed', () => {
        const manual = AL(CEA, WORK, { id: manualOverrideId(CEA.name, WORK), replacedType: 'correction' });
        const copy = AL(CEA, WORK, { id: 'roster-week-copy', source: 'roster_import', replacedType: 'shift' });
        const answers = new Map([[WORK, 'remove']]);
        assert.equal(plan(compare(CEA, [], [manual, copy], CLERKS_SAVED), [manual, copy], { answers }).writes[0].replacedFrom, 'correction');
        // A plain winner over a copy that replaced something: still asked (a row carries it), but the day showed plain leave.
        const plain = { ...manual, replacedType: undefined };
        const person = compare(CEA, [], [plain, copy], CLERKS_SAVED);
        assert.equal(person.appOnly[0].removal, 'replaced');
        assert.equal(plan(person, [plain, copy], { answers }).writes[0].replacedFrom, null);
        // And a remove verdict's rows carry nothing.
        const bare = AL(CEA, WORK2);
        assert.equal(plan(compare(CEA, [], [bare], CLERKS_SAVED), [bare]).writes[0].replacedFrom, null);
    });

    test('A REMOVAL NEVER TOUCHES 25 OR 26 DECEMBER IN ANY YEAR — a 2025 day too, which `writableDate` still allows an add on (30 Nov 2026)', () => {
        for (const date of ['2025-12-25', '2025-12-26']) {
            assert.deepEqual([writableDate(date), removableDate(date)], [true, false], `${date}: an add's guard as it was; a removal's is any year`);
            for (const removal of ['replaced', 'remove']) {
                const person = /** @type {any} */ ({ name: CEA.name, days: [], appOnly: [{ date, chargedTo: 2025, source: 'manual', removal, rows: [] }] });
                const p = plan(person, [AL(CEA, date)], { answers: new Map([[date, 'remove']]) });
                assert.deepEqual([p.writes, p.questions, p.removing, p.unanswered], [[], [], [], []], `${removal} on ${date}`);
            }
        }
    });

    test('the two guards hold for a removal as for every write: never on a Sunday, never on 25 or 26 December', () => {
        const sunday = (() => { for (let d = '2026-03-01'; ; d = plus(d, 1)) if (isSunday(d)) return d; })();
        // Built by hand: no honest comparison lists app-only leave on such a day.
        for (const date of [sunday, '2026-12-25', '2026-12-26']) {
            for (const removal of ['replaced', 'remove']) {
                const person = /** @type {any} */ ({ name: CEA.name, days: [], appOnly: [{ date, chargedTo: YEAR, source: 'manual', removal, rows: [] }] });
                const p = plan(person, [AL(CEA, date)], { answers: new Map([[date, 'remove']]) });
                assert.deepEqual([p.writes, p.questions, p.removing, p.unanswered], [[], [], [], []], `${removal} on ${date}`);
            }
        }
    });

    test('logLists names each removed day’s replaced type in removedReplaced — a part of removed, by the same test', () => {
        const { records, person } = swappedLeave();
        const bare = AL(CEA, WORK2);
        const all = [...records, bare];
        const both = compare(CEA, [], all, CLERKS_SAVED);
        assert.deepEqual(both.appOnly.map((/** @type {any} */ a) => [a.date, a.removal]), [[WORK, 'replaced'], [WORK2, 'remove']], 'premise');
        const p = plan(both, all, { answers: new Map([[WORK, 'remove']]) });
        const gone = new Map([[CEA.name, []]]);
        const attempted = new Map([[CEA.name, [WORK, WORK2]]]);
        const lists = logLists({ after: [compare(CEA, [], [], CLERKS_SAVED)], plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP, attempted });
        assert.deepEqual(lists.removed, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort());
        assert.deepEqual(lists.removedReplaced, [`${dayKey(CEA.name, WORK)}|shift`]);
        // A day still there did not land, so it is in neither list; nor is one the Save was refused on.
        const still = logLists({ after: [person], plans: [p], recordsByName: new Map([[CEA.name, [records[0]]]]), savedBy: ADMIN, uploadId: UP, attempted });
        assert.deepEqual([still.removed, still.removedReplaced], [[dayKey(CEA.name, WORK2)], []]);
        const refused = logLists({ after: [person], plans: [p], recordsByName: gone, savedBy: ADMIN, uploadId: UP, attempted, exclude: new Map([[CEA.name, [WORK]]]) });
        assert.deepEqual(refused.removedReplaced, []);
        const fields = /** @type {any} */ (logFields({ file: { year: YEAR, digest: 'sha256:' + 'e'.repeat(64), source: { sha256: 'f'.repeat(64),
            clerksLastSaved: CLERKS_SAVED } }, ...lists, inLine: ['x|2026-01-02'], savedBy: ADMIN, appVersion: '27.57' }));
        assert.deepEqual(fields.removedReplaced, [`${dayKey(CEA.name, WORK)}|shift`], 'and the log carries it');
    });
});

describe('leave cancelled in the app does not come back', () => {
    test('a day an earlier Save brought into line, now holding nothing, is shown as removed since and never written', () => {
        const person = compare(CEA, [leave(CEA, WORK), leave(CEA, WORK2), leave(CEA, REST)]);
        const protectedKeys = new Set([dayKey(CEA.name, WORK), dayKey(CEA.name, REST)]);
        const p = plan(person, [], { protectedKeys, answers: new Map([[REST, 'swapped']]) });
        assert.deepEqual(p.removedSince, [WORK, REST].sort(), 'in date order, as the comparison lists the days');
        assert.deepEqual(p.writes.map(w => w.date), [WORK2], 'a day new on the sheet is still added');
        assert.deepEqual(p.questions, [], 'a rest day removed since is not asked about');
    });

    test('A DAY A LATER SAVE REMOVED is the uploader’s removal, not the app’s: a later copy that has it again adds it back', () => {
        // Save A called WORK in line; Save B, later, removed it because its copy of the sheet lacked it.
        const file = { year: YEAR, digest: 'sha256:' + 'c'.repeat(64), source: { sha256: 'd'.repeat(64), clerksLastSaved: CLERKS_SAVED } };
        const base = { year: YEAR, fileDigest: 'sha256:' + 'a'.repeat(64), workbookSha256: 'b'.repeat(64), clerksLastSaved: CLERKS_SAVED,
            lastSavedByClerk: true, savedBy: ADMIN, appVersion: '27.52', added: [], writesMarked: true };
        const A = { ...base, id: 'A', savedAt: { seconds: 100 }, inLine: [dayKey(CEA.name, WORK)], removed: [] };
        const B = { ...base, id: 'B', savedAt: { seconds: 200 }, inLine: ['x|2026-01-02'], removed: [dayKey(CEA.name, WORK)] };
        const person = compare(CEA, [leave(CEA, WORK)]);
        /** @param {any[]} logs */
        const planned = logs => plan(person, [], { protectedKeys: judgeUploads({ logs, file }).protectedKeys });
        const p = planned([A, B]);
        assert.deepEqual([p.removedSince, p.writes.map(w => [w.kind, w.date])], [[], [['add', WORK]]]);
        // Without B, or with B BEFORE A, the day is still removed in the app since: never written.
        assert.deepEqual(planned([A]).removedSince, [WORK]);
        assert.deepEqual(planned([A, { ...B, savedAt: { seconds: 50 } }]).removedSince, [WORK], 'a removal before the claim leaves it standing');
        // B's Undo put the day back, which withdrew the removal: A's claim stands again.
        assert.deepEqual(planned([A, { ...B, undoneAt: { seconds: 300 }, undone: [], restored: [dayKey(CEA.name, WORK)] }]).removedSince, [WORK]);
    });

    test('a protected day the app still holds as leave is simply in line', () => {
        const records = [AL(CEA, WORK)];
        const p = plan(compare(CEA, [leave(CEA, WORK)], records), records, { protectedKeys: new Set([dayKey(CEA.name, WORK)]) });
        assert.deepEqual(p.removedSince, []);
        assert.deepEqual(p.writes, []);
    });
});

describe('the Save button and the "after" figures', () => {
    test('saveTotals counts the days written and the people they belong to, by kind', () => {
        const a = plan(compare(CEA, [leave(CEA, WORK), leave(CEA, REST)]), [], { answers: new Map([[REST, 'swapped']]) });
        const b = planPerson({ person: compare(CES, [leave(CES, find(CES, '2026-03-02', timed))]), records: [], confirmed: false, changedBy: ADMIN });
        assert.deepEqual(saveTotals([a, b]), { days: 2, people: 1, added: 1, swapped: 1, overAbsence: 0, overShift: 0, rewritten: 0, removed: 0, allowances: 0 });
    });

    test('each kind is counted apart: three added, one swapped rest day, two over an absence, four over a shift, one stored day rewritten', () => {
        // Built by hand, with UNEQUAL counts: above, one add beside one swapped rest day, a count of everything
        // that is NOT an add came out the same as the count of adds, so a reversed test went unseen.
        const w = (/** @type {string} */ kind) => ({ kind, replaces: [] });
        const plans = [{ name: 'Q. Example', writes: [w('add'), w('add'), w('add'), w('add-swapped'), w('add-over-absence'), w('add-over-absence'),
            w('add-over-shift'), w('add-over-shift'), w('add-over-shift'), w('add-over-shift'), w('swap')] }, { name: 'P. Example', writes: [] }];
        assert.deepEqual(saveTotals(/** @type {any} */ (plans)), { days: 11, people: 1, added: 3, swapped: 1, overAbsence: 2, overShift: 4, rewritten: 1, removed: 0, allowances: 0 });
        // An allowance the Save sets is named on the button too: for a person with days, and for one with none —
        // who is then one of the people the Save is for, though no day of theirs is written.
        const figure = { year: YEAR, old: null, next: 30 };
        const withAllowances = [{ ...plans[0], allowance: figure }, plans[1], { name: 'R. Example', writes: [], allowance: figure },
            { name: 'S. Example', writes: [], allowance: null }];
        assert.deepEqual(saveTotals(/** @type {any} */ (withAllowances)),
            { days: 11, people: 2, added: 3, swapped: 1, overAbsence: 2, overShift: 4, rewritten: 1, removed: 0, allowances: 2 });
    });

    test('recordsAfter: a removal takes only its leave rows — a record at its fixed id that is not leave stays, as it does in the Save (audit, 16 Dec 2026)', () => {
        // A legacy manual leave at a random id beats an older shift at the fixed id: the day is app-only leave,
        // and the removal deletes the leave row alone (al-leave-save.js → the fill). The "after" figures dropped
        // the shift too.
        const fixedShift = rec(CEA, WORK, 'shift', '06:00-14:00', { id: manualOverrideId(CEA.name, WORK) });
        const legacy = AL(CEA, WORK, { id: 'legacy-random' });
        const p = plan(compare(CEA, [], [fixedShift, legacy], CLERKS_SAVED), [fixedShift, legacy]);
        assert.deepEqual(p.writes.map(w => [w.kind, w.replaces.map(r => r.id)]), [['remove', ['legacy-random']]], 'premise: a removal of the leave row');
        assert.deepEqual(recordsAfter([fixedShift, legacy], p).map(r => r.id), [fixedShift.id]);
    });

    test('recordsAfter keeps the replaced type and the leave year, and drops what the write replaces', () => {
        const legacy = AL(CEA, REST, { id: 'legacy-random' });
        const person = compare(CEA, [leave(CEA, REST)], [legacy]);
        const p = plan(person, [legacy], { answers: new Map([[REST, 'swapped']]) });
        const after = recordsAfter([legacy, AL(CES, REST)], p, new Date(0));
        assert.deepEqual(after.map(r => r.id).sort(), [manualOverrideId(CEA.name, REST), after.find(r => r.memberName === CES.name).id].sort());
        const written = after.find(r => r.id === manualOverrideId(CEA.name, REST));
        assert.equal(written.replacedType, 'shift');
        assert.ok(written.createdAt instanceof Date, 'stamped as the page stamps its own copies');
    });
});

describe('what the logs already written say about a new file', () => {
    /** A log as every Save writes one now: its records carry its id (`writesMarked`, v26.15).
     *  @param {Partial<import('../al-leave-log.js').UploadLog>} o @returns {any} */
    const log = (o) => ({ year: YEAR, fileDigest: 'sha256:' + 'a'.repeat(64), workbookSha256: 'b'.repeat(64),
        clerksLastSaved: '2026-11-06T10:00:00Z', lastSavedByClerk: true, savedAt: { seconds: 100 }, savedBy: ADMIN,
        appVersion: '26.15', inLine: [], added: [], writesMarked: true, ...o });
    const file = (/** @type {string|null} */ saved, digest = 'sha256:' + 'c'.repeat(64)) =>
        ({ year: YEAR, digest, source: { sha256: 'd'.repeat(64), clerksLastSaved: saved, lastSavedByClerk: true } });

    test('a copy saved before the newest one logged is older; the same copy, or a newer one, is not', () => {
        const logs = ['2026-10-01T09:00:00Z', '2026-11-06T10:00:00Z', '2026-10-20T09:00:00Z'].map(s => log({ clerksLastSaved: s }));   // the server's order is not by date
        assert.equal(judgeUploads({ logs, file: file('2026-11-01T08:00:00Z') }).older, true);
        assert.equal(judgeUploads({ logs, file: file('2026-11-06T10:00:00Z') }).older, false, 'the same copy again finishes a Save');
        assert.equal(judgeUploads({ logs, file: file('2026-11-12T08:00:00Z') }).older, false);
        assert.equal(judgeUploads({ logs, file: file('2026-11-01T08:00:00Z') }).newest?.clerksLastSaved, '2026-11-06T10:00:00Z');
        assert.equal(judgeUploads({ logs: [], file: file('2026-11-01T08:00:00Z') }).older, false, 'the first upload has nothing to be older than');
    });

    test('only this year’s logs say which copy is newer; last year’s still protect the January they ran into', () => {
        // Last year's sheet ran into this January: a day it brought into line and the app has since lost must not come back.
        const other = log({ year: YEAR - 1, clerksLastSaved: '2027-01-30T10:00:00Z', inLine: [`A. Example|${YEAR}-01-05`] });
        const j = judgeUploads({ logs: [other, log({ fileDigest: 'sha256:' + 'c'.repeat(64) })], file: file('2026-11-06T10:00:00Z') });
        assert.equal(j.older, false, 'a later save time on last year’s log does not make this year’s copy older');
        assert.equal(j.newest?.year, YEAR, 'nor is it this year’s newest');
        assert.equal(j.protectedKeys.has(`A. Example|${YEAR}-01-05`), true);
    });

    test('a sheet for a year before last is a check only: the logs that protect its first January are no longer kept', () => {
        assert.equal(oldestSaveableYear(TODAY), Number(TODAY.slice(0, 4)) - 1);
        const judged = judgeUploads({ logs: [], file: file('2026-11-06T10:00:00Z') });
        const old = { ...file('2026-11-06T10:00:00Z'), year: Number(TODAY.slice(0, 4)) - 2 };
        assert.equal(saveRefusal({ file: old, todayStr: TODAY, judged }), 'old-year');
        assert.equal(saveRefusal({ file: { ...old, year: Number(TODAY.slice(0, 4)) - 1 }, todayStr: TODAY, judged }), null, 'last year’s may still be saved');
    });

    // THE FIRST SAVE OF A NEW YEAR DELETED THE LOGS LAST YEAR'S SHEET STILL NEEDS (audit, 16 Dec 2026). In
    // January last year's sheet can still be saved, and its check reads the year before's logs, which protect
    // its first January days; the prune kept only the saveable years, so a day cancelled in the app came back.
    describe('the logs every Save keeps are the ones the oldest saveable sheet reads', () => {
        test('on every day of a year, nothing the oldest saveable sheet’s check reads is pruned', () => {
            for (const today of ['2027-01-01', '2027-01-10', '2027-06-30', '2027-12-31']) {
                const oldest = oldestSaveableYear(today);
                assert.deepEqual(uploadLogYears(oldest), [oldest - 1, oldest], 'premise: a check reads its year and the year before');
                assert.ok(uploadLogYears(oldest).every(y => y >= oldestKeptLogYear(today)), `${today}: every year it reads is kept`);
                assert.equal(oldestKeptLogYear(today), oldest - 1, 'and nothing older is');
            }
        });

        test('the case it broke: last year’s sheet, saved in January, still protects a January day the year before’s log brought into line', () => {
            const today = '2027-01-10';
            const sheet = { year: 2026, digest: 'sha256:' + 'c'.repeat(64), source: { clerksLastSaved: '2027-01-08T10:00:00Z' } };
            const before = log({ year: 2025, clerksLastSaved: '2026-01-20T10:00:00Z', savedAt: { seconds: 100 }, inLine: ['A. Example|2026-01-14'] });
            assert.equal(oldestSaveableYear(today), 2026, 'premise: the 2026 sheet can still be saved');
            assert.ok(before.year >= oldestKeptLogYear(today), 'the 2025 log is kept by a Save made today');
            assert.deepEqual([...judgeUploads({ logs: [before], file: /** @type {any} */ (sheet) }).protectedKeys], ['A. Example|2026-01-14']);
        });
    });

    test('the protected days are every log’s days in line, less what its own undo took back', () => {
        const j = judgeUploads({ file: file('2026-11-12T08:00:00Z'), logs: [
            log({ inLine: ['A. Example|2026-03-02', 'A. Example|2026-03-03'], added: ['A. Example|2026-03-03'],
                  undone: ['A. Example|2026-03-03'] }),
            log({ inLine: ['B. Example|2026-04-01'] })] });
        assert.deepEqual([...j.protectedKeys].sort(), ['A. Example|2026-03-02', 'B. Example|2026-04-01']);
    });

    // A SAVE WHERE ONLY SWAPS LANDED ADDS NOTHING, AND IT HID THE UNDO: the one on offer is the latest Save that ADDED
    // leave, a later log that added none is passed over, and the undone days leave every log written before the undo.
    describe('the Undo on offer, and a later Save that added nothing', () => {
        const A = log({ id: 'A', savedAt: { seconds: 100 }, inLine: ['A. Example|2026-03-02', 'A. Example|2026-03-03'], added: ['A. Example|2026-03-03'] });
        const B = log({ id: 'B', savedAt: { seconds: 200 }, inLine: ['A. Example|2026-03-02', 'A. Example|2026-03-03'], added: [] });
        const judge = (/** @type {any[]} */ logs) => judgeUploads({ logs, file: file('2026-11-06T10:00:00Z') });

        test('premise: the swap-only Save is the newest', () => {
            assert.equal(judge([A, B]).newest?.id, 'B');
        });

        test('its Undo is still offered, past the later Save that added nothing', () => {
            assert.equal(judge([A, B]).undoable?.id, 'A');
            assert.equal(judge([B, A]).undoable?.id, 'A', 'whatever order the logs were read in');
        });

        test('the newest Save that added is the one offered, when it is the newest', () => {
            const C = log({ id: 'C', savedAt: { seconds: 300 }, inLine: ['B. Example|2026-04-01'], added: ['B. Example|2026-04-01'] });
            assert.equal(judge([A, B, C]).undoable?.id, 'C');
        });

        test('ONE UNDO: once the latest Save that added is undone, nothing earlier is offered', () => {
            const C = log({ id: 'C', savedAt: { seconds: 300 }, inLine: ['B. Example|2026-04-01'], added: ['B. Example|2026-04-01'],
                undoneAt: { seconds: 400 }, undone: ['B. Example|2026-04-01'] });
            assert.equal(judge([A, B, C]).undoable, null, 'A is not offered behind an undone C');
            assert.equal(judge([{ ...A, undoneAt: { seconds: 300 }, undone: A.added }, B]).undoable, null);
        });

        test('nothing added anywhere: no Undo', () => {
            assert.equal(judge([B]).undoable, null);
        });

        test('a Save that marked its days is never named as one that did not', () => {
            assert.equal(judge([A, B]).unmarked, null);
        });

        test('an undo takes its days out of the later log too — the Undo removed them, not somebody in the app', () => {
            const undone = { ...A, undoneAt: { seconds: 300 }, undone: ['A. Example|2026-03-03'] };
            assert.deepEqual([...judge([undone, B]).protectedKeys].sort(), ['A. Example|2026-03-02'],
                'the later log still says 3 March was in line; without this, it would be stuck as "removed since"');
        });

        test('…but a log written AFTER the undo keeps its claim', () => {
            const undone = { ...A, undoneAt: { seconds: 150 }, undone: ['A. Example|2026-03-03'] };
            assert.equal(judge([undone, B]).protectedKeys.has('A. Example|2026-03-03'), true, 'B brought it back into line after the undo');
        });
    });

    // A SAVE LOGGED LATE TOOK THE UNDO AWAY FROM A LATER SAVE (audit, 16 Dec 2026). Save A lands but its read after fails, so
    // the next check writes its log, stamped then; Save B, made in between, is logged at once. By `savedAt` alone A read as the
    // latest, and B's Undo was never offered. Every comparison of a log's time now goes by when its Save BEGAN.
    describe('a Save whose log was written late, by a later check', () => {
        const at = (/** @type {number} */ seconds) => ({ seconds });
        const A = log({ id: 'A', startedAt: at(1000), savedAt: at(1300), inLine: ['X. Example|2026-03-03'], added: ['X. Example|2026-03-03'] });
        const B = log({ id: 'B', startedAt: at(1100), savedAt: at(1110), inLine: ['Y. Example|2026-04-07'], added: ['Y. Example|2026-04-07'] });
        const judge = (/** @type {any[]} */ logs) => judgeUploads({ logs, file: file('2026-11-06T10:00:00Z') });

        test('premise: A’s log was written after B’s, though A was saved first', () => {
            assert.ok(A.savedAt.seconds > B.savedAt.seconds && A.startedAt.seconds < B.startedAt.seconds);
        });

        test('the Save made last is the one offered, and named the newest', () => {
            for (const logs of [[A, B], [B, A]]) {
                assert.equal(judge(logs).undoable?.id, 'B');
                assert.equal(judge(logs).newest?.id, 'B');
            }
        });

        test('one Undo: once B is undone nothing earlier is offered — and A undone first never hides B', () => {
            assert.equal(judge([A, { ...B, undoneAt: at(1400), undone: B.added }]).undoable, null);
            // The case that broke: A (offered by mistake) was undone, and B was never offered again.
            assert.equal(judge([B, { ...A, undoneAt: at(1400), undone: A.added }]).undoable?.id, 'B');
        });

        test('an undo made between A’s Save and its late log takes A’s claim too', () => {
            // Z, an earlier Save, is undone at 1200: after A was saved (1000), before its log (1300). A's day in
            // line was read after the undo, but judged by when A's log was stamped it kept the day protected.
            const Z = log({ id: 'Z', startedAt: at(500), savedAt: at(510), inLine: ['X. Example|2026-03-03'], added: ['X. Example|2026-03-03'],
                undoneAt: at(1200), undone: ['X. Example|2026-03-03'] });
            assert.equal(judge([Z, A]).protectedKeys.has('X. Example|2026-03-03'), false);
        });

        test('a removal made by a Save logged late is judged from when it began', () => {
            // R removed the day at 1000 and was logged at 1300; L brought it back into line at 1150. L's claim stands.
            const R = log({ id: 'R', startedAt: at(1000), savedAt: at(1300), removed: ['X. Example|2026-03-03'] });
            const L = log({ id: 'L', startedAt: at(1150), savedAt: at(1160), inLine: ['X. Example|2026-03-03'] });
            assert.equal(judge([R, L]).protectedKeys.has('X. Example|2026-03-03'), true);
        });

        test('logBegan: the earlier of the two, never a fast clock’s later one, and `savedAt` alone without a start', () => {
            assert.equal(logBegan(A), 1_000_000);
            assert.equal(logBegan({ startedAt: at(2000), savedAt: at(1300) }), 1_300_000, 'a start after the stamp changes nothing');
            assert.equal(logBegan({ savedAt: at(1300) }), 1_300_000);
            assert.equal(logBegan({ startedAt: at(1000) }), 0, 'no stamp, no time');
        });

        test('saveStart: this device’s clock, unless that puts the Save before one already logged, undone or made from this page', () => {
            const start = (/** @type {any[]} */ logs, last = 0) => saveStart(logs, last, 900_000).getTime();
            assert.equal(start([]), 900_000);
            assert.equal(start([{ ...A, savedAt: at(800) }]), 900_000, 'a clock that is right is used as it is');
            const slow = start([A, B]);
            assert.ok(slow > 1_300_000 && start([A, { ...B, undoneAt: at(1400) }]) > 1_400_000 && start([A, B], slow) > slow);
            // So the Save made last is offered, on a device whose clock is behind.
            assert.equal(judge([A, B, log({ id: 'C', startedAt: { seconds: slow / 1000 }, savedAt: at(1500), added: ['Y. Example|2026-04-08'], inLine: ['Y. Example|2026-04-08'] })]).undoable?.id, 'C');
        });

        test('logCounts counts each list once, and changedDays is their sum', () => {
            const l = { added: ['a', 'b'], removed: ['c'], allowances: ['d', 'e', 'f'] };
            assert.deepEqual(logCounts(l), { added: 2, removed: 1, allowances: 3 });
            assert.equal(changedDays(l), 6);
            assert.deepEqual(logCounts(null), { added: 0, removed: 0, allowances: 0 });
        });
    });

    // A SAVE FROM BEFORE THE MARK IS NAMED, AND NOT UNDONE (review, 18 Nov 2026). Its records carry no id,
    // so a day changed since cannot be told from its own: judged by date, its Undo took back a change the
    // same admin made between the Save and its log. The card names it and says why there is no Undo.
    describe('a Save from before the app marked its days', () => {
        /** A log as a Save wrote one before v26.15: no `writesMarked` at all. @param {any} o */
        const unmarkedLog = (o) => { const l = log({ appVersion: '26.13', ...o }); delete l.writesMarked; return l; };
        const OLD = unmarkedLog({ id: 'OLD', savedAt: { seconds: 100 }, inLine: ['A. Example|2026-03-03'], added: ['A. Example|2026-03-03'] });
        const judge = (/** @type {any[]} */ logs) => judgeUploads({ logs, file: file('2026-11-06T10:00:00Z') });

        test('premise: it has no mark', () => {
            assert.equal('writesMarked' in OLD, false);
        });

        test('it is named, and its Undo is not offered', () => {
            const j = judge([OLD]);
            assert.equal(j.undoable, null, 'no Undo for a Save whose days cannot be told from a change made since');
            assert.equal(j.unmarked?.id, 'OLD', 'and the card is told which Save it is, to say why');
        });

        test('a later Save that added nothing does not hide it', () => {
            const swaps = log({ id: 'SWAPS', savedAt: { seconds: 200 }, added: [] });
            assert.equal(judge([OLD, swaps]).unmarked?.id, 'OLD');
            assert.equal(judge([OLD, swaps]).undoable, null);
        });

        test('a marked Save after it is offered as before, and the old one is no longer named', () => {
            const NEW = log({ id: 'NEW', savedAt: { seconds: 200 }, inLine: ['B. Example|2026-04-01'], added: ['B. Example|2026-04-01'] });
            const j = judge([OLD, NEW]);
            assert.equal(j.undoable?.id, 'NEW');
            assert.equal(j.unmarked, null);
        });

        test('once undone, it is neither offered nor named', () => {
            const j = judge([{ ...OLD, undoneAt: { seconds: 300 }, undone: OLD.added }]);
            assert.equal(j.undoable, null);
            assert.equal(j.unmarked, null);
        });
    });

    test('a Save is refused before anything is written: no save time, too old, or an older copy', () => {
        const judged = judgeUploads({ logs: [], file: file('2026-11-06T10:00:00Z') });
        assert.equal(saveRefusal({ file: file(null), todayStr: TODAY, judged }), 'age-unknown');
        // Saved on a day still to come: leave booked today would look older than the sheet, so the Save would remove it,
        // and every real copy after it would be refused as older.
        assert.equal(saveRefusal({ file: file('2026-11-15T10:00:00Z'), todayStr: TODAY, judged }), 'age-unknown', 'the day after TODAY');
        assert.equal(saveRefusal({ file: file(`${TODAY}T10:00:00Z`), todayStr: TODAY, judged }), null, 'saved today is allowed');
        assert.equal(LEAVE_FILE_MAX_AGE_DAYS, 14, 'premise: the two dates below are 14 and 15 days before TODAY');
        assert.equal(saveRefusal({ file: file('2026-10-31T10:00:00Z'), todayStr: TODAY, judged }), null, 'exactly 14 days is allowed');
        assert.equal(saveRefusal({ file: file('2026-10-30T10:00:00Z'), todayStr: TODAY, judged }), 'too-old');
        const older = judgeUploads({ logs: [log({ clerksLastSaved: '2026-11-10T10:00:00Z' })], file: file('2026-11-06T10:00:00Z') });
        assert.equal(saveRefusal({ file: file('2026-11-06T10:00:00Z'), todayStr: TODAY, judged: older }), 'older-copy');
    });
});

describe('the log is built from what the app holds after the Save', () => {
    test('inLine is every held day of every compared person; added only the days the read shows are this Save’s own', () => {
        const person = compare(CEA, [leave(CEA, WORK), leave(CEA, WORK2), leave(CEA, REST)]);
        const p = plan(person, [], { answers: new Map([[REST, 'swapped']]) });
        assert.equal(p.writes.length, 3);
        const at = new Map(p.writes.map(w => [w.date, w]));
        // What the server holds after: WORK landed as this Save's own; WORK2 never landed; REST was
        // rewritten by a colleague between the Save and the read, which took the Save's mark off it.
        const read = [
            { id: manualOverrideId(CEA.name, WORK), ...at.get(WORK)?.fields, uploadId: UP, createdAt: { seconds: 5 } },
            { id: manualOverrideId(CEA.name, REST), ...at.get(REST)?.fields, changedBy: 'C. Manager', createdAt: { seconds: 6 } },
        ];
        const other = AL(CES, find(CES, '2026-03-02', timed));
        const after = [compare(CEA, [leave(CEA, WORK), leave(CEA, WORK2), leave(CEA, REST)], read),
            compare(CES, [leave(CES, other.date)], [other])];
        const lists = logLists({ after, plans: [p], recordsByName: new Map([[CEA.name, read], [CES.name, [other]]]), savedBy: ADMIN, uploadId: UP });
        assert.deepEqual(lists.inLine, [dayKey(CEA.name, WORK), dayKey(CEA.name, REST), dayKey(CES.name, other.date)].sort());
        assert.deepEqual(lists.added, [dayKey(CEA.name, WORK)]);
        // A day the Save added is in line whatever the comparison after it said: the rules refuse a log whose
        // `added` holds a day its `inLine` does not, and a Save with no log has no Undo.
        const bare = logLists({ after: [], plans: [p], recordsByName: new Map([[CEA.name, read]]), savedBy: ADMIN, uploadId: UP });
        assert.deepEqual([bare.added, bare.inLine], [[dayKey(CEA.name, WORK)], [dayKey(CEA.name, WORK)]]);
    });

    test('a rewrite of a stored day is never "added": an undo cannot honestly put the old record back', () => {
        const stored = AL(CEA, REST, { id: manualOverrideId(CEA.name, REST) });
        const p = plan(compare(CEA, [leave(CEA, REST)], [stored]), [stored], { answers: new Map([[REST, 'swapped']]) });
        const read = [{ id: stored.id, ...p.writes[0].fields, uploadId: UP, createdAt: { seconds: 9 } }];
        const lists = logLists({ after: [compare(CEA, [leave(CEA, REST)], read)], plans: [p], recordsByName: new Map([[CEA.name, read]]),
            savedBy: ADMIN, uploadId: UP });
        assert.deepEqual(lists.added, []);
        assert.deepEqual(lists.inLine, [dayKey(CEA.name, REST)]);
    });

    test('what the receipt counts: every write the read shows landed as written, a rewrite of a stored day included', () => {
        const person = compare(CEA, [leave(CEA, WORK), leave(CEA, WORK2), leave(CEA, REST)]);
        const p = plan(person, [], { answers: new Map([[REST, 'swapped']]) });
        const at = new Map(p.writes.map(w => [w.date, w]));
        // WORK landed; WORK2 holds a colleague's record; REST holds leave without the swap answered.
        // All three carry the Save's mark, so each check below is tested on its own.
        const read = [
            { id: manualOverrideId(CEA.name, WORK), ...at.get(WORK)?.fields, uploadId: UP, createdAt: { seconds: 5 } },
            { id: manualOverrideId(CEA.name, WORK2), ...at.get(WORK2)?.fields, changedBy: 'C. Manager', uploadId: UP, createdAt: { seconds: 6 } },
            { id: manualOverrideId(CEA.name, REST), ...at.get(REST)?.fields, replacedType: undefined, uploadId: UP, createdAt: { seconds: 7 } },
        ];
        const landed = () => landedWrites({ plans: [p], recordsByName: new Map([[CEA.name, read]]), savedBy: ADMIN, uploadId: UP });
        assert.deepEqual([...landed()], [[CEA.name, [WORK]]]);
        read[2].replacedType = at.get(REST)?.fields.replacedType;
        assert.deepEqual(landed().get(CEA.name)?.slice().sort(), [WORK, REST].sort(), 'the swap answer is part of what was written');
        // …and so is being a manual record: one a roster upload wrote is not the Save's, mark or no mark.
        read[0] = { ...read[0], source: 'roster_import' };
        assert.deepEqual([...landed()], [[CEA.name, [REST]]]);
        read[0] = { ...read[0], source: 'manual' };
        assert.equal(landedWrites({ plans: [p], recordsByName: new Map(), savedBy: ADMIN, uploadId: UP }).size, 0, 'nothing read, nothing landed');
        // A rewrite (the stored day answered "swapped") landed is saved, though an Undo never takes it back.
        const stored = AL(CEA, REST2, { id: manualOverrideId(CEA.name, REST2) });
        const q = plan(compare(CEA, [leave(CEA, REST2)], [stored]), [stored], { answers: new Map([[REST2, 'swapped']]) });
        assert.equal(q.writes[0]?.kind, 'swap');
        const back = [{ id: stored.id, ...q.writes[0].fields, uploadId: UP, createdAt: { seconds: 9 } }];
        assert.deepEqual(landedWrites({ plans: [q], recordsByName: new Map([[CEA.name, back]]), savedBy: ADMIN, uploadId: UP }).get(CEA.name), [REST2]);
        assert.equal(landedWrites({ plans: [q], recordsByName: new Map([[CEA.name, [stored]]]), savedBy: ADMIN, uploadId: UP }).size, 0,
            'the stored day as it was is not the rewrite');
        assert.equal(landedWrites({ plans: [q], recordsByName: new Map([[CEA.name, back]]), savedBy: ADMIN, uploadId: UP,
            kinds: ['add', 'add-swapped'] }).size, 0);
    });

    test('a day the Save was refused on is never its own, whatever the read finds there — even a record carrying its mark (review, 15 Nov 2026)', () => {
        const days = [leave(CEA, WORK), leave(CEA, WORK2)];
        const p = plan(compare(CEA, days), []);
        const at = new Map(p.writes.map(w => [w.date, w]));
        // Both days read back exactly as the Save writes them, mark and all: WORK landed, and WORK2 is the
        // rare day a re-run was refused on after an earlier attempt of it landed with its answer lost.
        const read = [WORK, WORK2].map((d, i) => ({ id: manualOverrideId(CEA.name, d), ...at.get(d)?.fields, uploadId: UP,
            createdAt: { seconds: 5 + i } }));
        const recordsByName = new Map([[CEA.name, read]]);
        const exclude = new Map([[CEA.name, [WORK2]], [CES.name, [WORK]]]);
        assert.deepEqual(landedWrites({ plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP }).get(CEA.name), [WORK, WORK2], 'the premise: alike');
        assert.deepEqual([...landedWrites({ plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP, exclude })], [[CEA.name, [WORK]]],
            'not counted as saved; another person’s refusal takes nothing of this one’s');
        const lists = logLists({ after: [compare(CEA, days, read)], plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP, exclude });
        assert.deepEqual(lists.added, [dayKey(CEA.name, WORK)], 'so an Undo can never take it back: kept is the side to be wrong on');
        assert.deepEqual(lists.inLine, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort(), 'it is still in line: the app holds it as leave');
    });

    test('a record is the Save’s only while it carries the Save’s id: the admin’s own booking, field for field, is not (external review, 15 Nov 2026)', () => {
        const days = [leave(CEA, WORK), leave(CEA, WORK2)];
        const p = plan(compare(CEA, days), []);
        const at = new Map(p.writes.map(w => [w.date, w]));
        // WORK2 is exactly what the Save writes, by the same admin — booked by hand in Admin, or another tab.
        const read = [
            { id: manualOverrideId(CEA.name, WORK), ...at.get(WORK)?.fields, uploadId: UP, createdAt: { seconds: 5 } },
            { id: manualOverrideId(CEA.name, WORK2), ...at.get(WORK2)?.fields, createdAt: { seconds: 6 } },
        ];
        const recordsByName = new Map([[CEA.name, read]]);
        const landed = (/** @type {any} */ uploadId) => landedWrites({ plans: [p], recordsByName, savedBy: ADMIN, uploadId });
        assert.deepEqual([...landed(UP)], [[CEA.name, [WORK]]], 'counted only where the mark is');
        assert.equal(landed(OTHER_UP).size, 0, 'another Save’s mark is not this one’s');
        for (const none of [undefined, null, '']) assert.equal(landed(none).size, 0, `with no id (${none}) nothing landed — never every unmarked record`);
        const lists = logLists({ after: [compare(CEA, days, read)], plans: [p], recordsByName, savedBy: ADMIN, uploadId: UP });
        assert.deepEqual(lists.added, [dayKey(CEA.name, WORK)], 'so the log never calls the admin’s booking the Save’s');
        assert.deepEqual(lists.inLine, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)].sort());
    });

    test('logFields carries the file’s own identity, and refuses an empty log or one too long for the rules', () => {
        const file = { year: YEAR, digest: 'sha256:' + 'e'.repeat(64),
            source: { sha256: 'f'.repeat(64), clerksLastSaved: '2026-11-06T10:00:00Z', lastSavedByClerk: null } };
        assert.deepEqual(logFields({ file, inLine: ['x|2026-01-02'], added: [], savedBy: ADMIN, appVersion: '26.12' }), {
            year: YEAR, fileDigest: file.digest, workbookSha256: file.source.sha256, clerksLastSaved: '2026-11-06T10:00:00Z',
            lastSavedByClerk: null, savedBy: ADMIN, appVersion: '26.12', inLine: ['x|2026-01-02'], added: [], writesMarked: true, removed: [], fromAbsence: [],
            removedReplaced: [], fromShift: [], allowances: [] },
            'and it says its Save marked every record, so its Undo goes by the mark');
        assert.equal(logFields({ file, inLine: [], added: [], savedBy: ADMIN, appVersion: '26.12' }), null);
        // Review, 1 Dec 2026: a Save that only REMOVED, or only SET an allowance, holds nothing in line and is still recorded —
        // without its log it had no Undo. (firestore.rules accepts it from v27.76.)
        assert.deepEqual(logFields({ file, inLine: [], added: [], removed: ['x|2026-01-02'], savedBy: ADMIN, appVersion: '27.77' })?.removed, ['x|2026-01-02']);
        assert.deepEqual(logFields({ file, inLine: [], added: [], allowances: ['x|2026||30'], savedBy: ADMIN, appVersion: '27.77' })?.allowances, ['x|2026||30']);
        // When the Save began goes on the log, and a value that is no date is left off.
        const began = new Date(Date.UTC(2026, 11, 1, 9));
        assert.equal(logFields({ file, inLine: ['x|2026-01-02'], added: [], savedBy: ADMIN, appVersion: '27.77', startedAt: began })?.startedAt, began);
        for (const startedAt of [null, new Date(NaN), /** @type {any} */ ('2026-12-01')]) {
            assert.equal('startedAt' in /** @type {any} */ (logFields({ file, inLine: ['x|2026-01-02'], added: [], savedBy: ADMIN, appVersion: '27.77', startedAt })), false);
        }
        // Who last saved the workbook is true, false or not known (null) — the only three the rules take.
        for (const [given, want] of /** @type {Array<[any, boolean|null]>} */ ([[true, true], [false, false], [undefined, null], ['yes', null]])) {
            assert.equal(logFields({ file: { ...file, source: { ...file.source, lastSavedByClerk: given } }, inLine: ['x|2026-01-02'], added: [],
                savedBy: ADMIN, appVersion: '27.77' })?.lastSavedByClerk, want, JSON.stringify(given));
        }
        const many = Array.from({ length: LOG_MAX_DAYS + 1 }, (_, i) => `x|${i}`);
        assert.equal(logFields({ file, inLine: many, added: [], savedBy: ADMIN, appVersion: '26.12' }), null);
        const figures = Array.from({ length: LOG_MAX_ALLOWANCES + 1 }, (_, i) => `x${i}|2026||30`);
        assert.equal(logFields({ file, inLine: ['x|2026-01-02'], added: [], allowances: figures, savedBy: ADMIN, appVersion: '27.77' }), null,
            'nor one setting more allowances than the rules let a log hold');
        assert.equal(logFields({ file, inLine: ['x|2026-01-02'], added: [], allowances: figures.slice(1), savedBy: ADMIN, appVersion: '27.77' })?.allowances.length,
            LOG_MAX_ALLOWANCES, 'exactly the cap is a log');
        assert.equal(logFields({ file, inLine: ['x|2026-01-02'], added: [], removed: many, savedBy: ADMIN, appVersion: '26.12' }), null,
            'nor one removing more days than the rules let a log hold');
        assert.equal(logFields({ file: { ...file, source: { ...file.source, clerksLastSaved: null } }, inLine: ['x|2026-01-02'],
            added: [], savedBy: ADMIN, appVersion: '26.12' }), null);
    });

    // Each list's cap is the one firestore.rules puts on a log: above it the client would build a log the rules refuse.
    // `removed` shares `inLine`'s, so a log removing as many days as it may hold in line is accepted.
    test('LOG_MAX_DAYS and LOG_MAX_ALLOWANCES are the caps firestore.rules puts on a log', () => {
        const rules = readFileSync(new URL('./firestore.rules', REPO_ROOT_URL), 'utf8');
        const block = rules.slice(rules.indexOf('match /alUploads/'));
        for (const [list, want] of /** @type {[string, number][]} */ ([['inLine', LOG_MAX_DAYS], ['removed', LOG_MAX_DAYS], ['allowances', LOG_MAX_ALLOWANCES]])) {
            const cap = new RegExp(`${list}\\.size\\(\\) <= (\\d+)`).exec(block);
            assert.ok(cap, `the cap on ${list} was not found in the alUploads rules`);
            assert.equal(Number(cap[1]), want, list);
        }
    });
});

describe('what an Undo may take back', () => {
    const savedAt = { seconds: 500 };
    /** A record as the Save wrote it, carrying its id. @param {string} date @param {Record<string, any>} [o] */
    const own = (date, o = {}) => ({ id: manualOverrideId(CEA.name, date), memberName: CEA.name, date, type: 'annual_leave', value: 'AL',
        note: '', source: 'manual', changedBy: ADMIN, uploadId: UP, createdAt: { seconds: 400 }, ...o });
    /** A log as a Save writes one now, saying its records carry its id. @param {string[]} added @returns {any} */
    const marked = added => ({ id: UP, savedAt, savedBy: ADMIN, writesMarked: true, added });

    test('a day still carrying the Save’s id is removed; one rewritten since, by anybody, is kept; one already gone is neither', () => {
        const log = marked([dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2), dayKey(CEA.name, REST), dayKey(CEA.name, REST2), 'not a key']);
        // WORK2 rewritten since by the log's own author, as Admin writes it: no mark. REST by a colleague.
        const records = [own(WORK), own(WORK2, { uploadId: undefined, createdAt: { seconds: 600 } }),
            own(REST, { changedBy: 'C. Manager', uploadId: undefined })];
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, records]]) });
        assert.deepEqual(u.remove.map(r => r.date), [WORK]);
        assert.deepEqual(u.kept, [dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)]);
        assert.deepEqual(u.gone, [dayKey(CEA.name, REST2)]);
    });

    test('THE SAME ADMIN’S CHANGE BETWEEN THE SAVE AND ITS LOG is kept: stamped before the log and by its author, it has lost the mark (external review, 15 Nov 2026)', () => {
        const log = marked([dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)]);
        // The Save wrote both days (400); the admin re-saved WORK2 in another tab (450); the log came last (500).
        const changed = own(WORK2, { uploadId: undefined, createdAt: { seconds: 450 } });
        const recordsByName = new Map([[CEA.name, [own(WORK), changed]]]);
        // Judged by date, as a log from before the mark once was, the change counted as the Save's and went
        // with the Undo. Such a log now takes nothing back at all (the next test).
        const u = planUndo({ log, recordsByName });
        assert.deepEqual(u.remove.map(r => r.date), [WORK]);
        assert.deepEqual(u.kept, [dayKey(CEA.name, WORK2)]);
    });

    test('A LOG FROM BEFORE THE MARK TAKES BACK NOTHING — not even a day exactly as its Save wrote it (review, 18 Nov 2026)', () => {
        // A Save before v26.15 wrote no id on its records, so its own day and the same admin's later
        // change to it look alike: the date rule took both. Now neither goes; the admin removes by hand.
        const added = [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)];
        const unmarked = { id: UP, savedAt, savedBy: ADMIN, added };
        const asWritten = own(WORK, { uploadId: undefined });
        const changedInTheGap = own(WORK2, { uploadId: undefined, createdAt: { seconds: 450 } });
        const u = planUndo({ log: /** @type {any} */ (unmarked), recordsByName: new Map([[CEA.name, [asWritten, changedInTheGap]]]) });
        assert.deepEqual(u.remove, [], 'nothing is taken back from a Save that never marked its days');
        assert.deepEqual(u.kept, [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)], 'every day still there is kept');
        assert.deepEqual(u.gone, [dayKey(CEA.name, REST)], 'and a day already gone is still reported gone');
    });

    test('a marked log takes back nothing carrying another Save’s id, and nothing at all without an id of its own', () => {
        const log = marked([dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)]);
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, [own(WORK, { uploadId: OTHER_UP }), own(WORK2)]]]) });
        assert.deepEqual(u.remove.map(r => r.date), [WORK2]);
        assert.deepEqual(u.kept, [dayKey(CEA.name, WORK)]);
        for (const id of [undefined, '']) {
            const records = [own(WORK, { uploadId: id }), own(WORK2, { uploadId: id })];
            const none = planUndo({ log: { ...log, id }, recordsByName: new Map([[CEA.name, records]]) });
            assert.deepEqual(none.remove, [], `a log with no id (${JSON.stringify(id)}) matches no record, unmarked ones least of all`);
        }
    });

    test('a marked record is the Save’s own only as the Save wrote it: by the log’s author, and manual', () => {
        const log = marked([dayKey(CEA.name, WORK)]);
        assert.deepEqual(planUndo({ log, recordsByName: new Map([[CEA.name, [own(WORK)]]]) }).remove.map(r => r.date), [WORK], 'premise: as written, it goes');
        for (const o of [{ changedBy: 'C. Manager' }, { source: 'roster_import' }]) {
            const u = planUndo({ log, recordsByName: new Map([[CEA.name, [own(WORK, o)]]]) });
            assert.deepEqual([u.remove, u.kept], [[], [dayKey(CEA.name, WORK)]], JSON.stringify(o));
        }
    });

    test('a day no longer leave is kept, whatever it carries', () => {
        for (const log of [marked([dayKey(CEA.name, WORK)]), { savedAt, savedBy: ADMIN, added: [dayKey(CEA.name, WORK)] }]) {
            const u = planUndo({ log: /** @type {any} */ (log), recordsByName: new Map([[CEA.name, [own(WORK, { type: 'sick', value: 'SICK' })]]]) });
            assert.deepEqual(u.remove, []);
            assert.deepEqual(u.kept, [dayKey(CEA.name, WORK)]);
        }
    });

    test('A REMOVED DAY COMES BACK where the day still holds nothing — as plain leave, by whoever undoes it', () => {
        const log = { ...marked([]), removed: [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)] };
        // WORK2 was booked again since; REST has a shift on it now. Either is somebody's since, and kept.
        const records = [AL(CEA, WORK2), rec(CEA, REST, 'shift', '10:00-18:00')];
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
        assert.deepEqual(u.restore.map(w => w.date), [WORK]);
        const w = u.restore[0];
        assert.deepEqual([w.kind, w.fixedId, w.shown, w.replaces], ['add', manualOverrideId(CEA.name, WORK), null, []],
            'checked like a Save’s add: the fixed id must still hold nothing');
        assert.deepEqual(w.fields, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '', source: 'manual',
            changedBy: 'B. Undoer', replacedType: null, leaveYear: null });
        assert.deepEqual(u.kept, [dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)]);
        assert.deepEqual([u.remove, u.gone], [[], []]);
    });

    test('A REMOVED NEXT-JANUARY DAY COMES BACK CHARGED TO THE SHEET’S YEAR, as it was when the Save removed it', () => {
        // The Save removes a next-January day only when it is charged to the sheet's year (al-leave-compare.js
        // → removalVerdict); put back on its own year, the Undo would move a day of allowance into the next.
        const log = { ...marked([]), year: 2026, removed: [dayKey(CEA.name, NEXT_JAN_WORK), dayKey(CEA.name, WORK)] };
        const u = planUndo({ log, recordsByName: new Map() });
        assert.deepEqual(u.restore.map(w => [w.date, w.fields?.leaveYear]), [[NEXT_JAN_WORK, 2026], [WORK, null]]);
    });

    test('A DAY AN EARLIER PRESS PUT BACK is already back: written nothing, counted as put back — an Undo cut short is finished', () => {
        const log = { ...marked([]), removed: [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)] };
        /** The restore an earlier press of this Undo wrote, at the fixed id, with the log's mark. @param {string} date @param {Record<string, any>} [o] */
        const restored = (date, o = {}) => own(date, { changedBy: 'B. Undoer', createdAt: { seconds: 700 }, ...o });
        // WORK: put back by the earlier press. WORK2: the same, but somebody rebooked it since (no mark).
        // REST: put back, then a shift written beside it since.
        const records = [restored(WORK), restored(WORK2, { uploadId: undefined }), restored(REST), rec(CEA, REST, 'shift', '10:00-18:00', { createdAt: { seconds: 800 } })];
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
        assert.deepEqual(u.already, [dayKey(CEA.name, WORK)]);
        assert.deepEqual(u.restore, [], 'nothing is written twice');
        assert.deepEqual(u.kept, [dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)]);
        // Another Save's mark, or another type, is not this Undo's restore.
        for (const o of [{ uploadId: OTHER_UP }, { type: 'sick', value: 'SICK' }, { source: 'roster_import' }]) {
            const v = planUndo({ log: { ...log, removed: [dayKey(CEA.name, WORK)] }, recordsByName: new Map([[CEA.name, [restored(WORK, o)]]]) });
            assert.deepEqual([v.already, v.kept], [[], [dayKey(CEA.name, WORK)]], JSON.stringify(o));
        }
    });

    test('A RECORD THAT WAS UNDER THE LEAVE BEFORE THE SAVE does not stop it coming back: only a write since does', () => {
        // The Save removed only the day's leave, so an older roster-upload shift can surface once it went.
        const log = { ...marked([]), removed: [dayKey(CEA.name, WORK)] };
        const under = rec(CEA, WORK, 'shift', '06:00-14:00', { source: 'roster_import', createdAt: { seconds: 300 } });
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, [under]]]), undoneBy: 'B. Undoer' });
        assert.deepEqual([u.restore.map(w => [w.date, w.fixedId, w.shown, w.replaces]), u.kept],
            [[[WORK, manualOverrideId(CEA.name, WORK), null, []]], []], 'the restore itself is checked as before');
        for (const createdAt of [{ seconds: 600 }, null, undefined]) {
            const v = planUndo({ log, recordsByName: new Map([[CEA.name, [{ ...under, createdAt }]]]) });
            assert.deepEqual([v.restore, v.kept], [[], [dayKey(CEA.name, WORK)]], `stamped ${JSON.stringify(createdAt)}: written since, or cannot tell`);
        }
        const unknown = planUndo({ log: { ...log, savedAt: undefined }, recordsByName: new Map([[CEA.name, [under]]]) });
        assert.deepEqual(unknown.kept, [dayKey(CEA.name, WORK)], 'with no time on the log, nothing can be told older than it');
        // An earlier press's restore beside that older record is still already back.
        const back = own(WORK, { changedBy: 'B. Undoer', createdAt: { seconds: 700 } });
        assert.deepEqual(planUndo({ log, recordsByName: new Map([[CEA.name, [under, back]]]) }).already, [dayKey(CEA.name, WORK)]);
    });

    // Review, 1 Dec 2026: a log that could not be written at once is written from a later check, so its `savedAt`
    // comes after anything changed in between — and that change then read as one made BEFORE the Save.
    test('A LOG WRITTEN LATE: "written since" runs from when the Save BEGAN (`startedAt`), the earlier of the two', () => {
        const under = rec(CEA, WORK, 'shift', '06:00-14:00', { source: 'roster_import', createdAt: { seconds: 300 } });
        const late = { ...marked([]), removed: [dayKey(CEA.name, WORK)], savedAt: { seconds: 400 } };
        assert.deepEqual(planUndo({ log: late, recordsByName: new Map([[CEA.name, [under]]]) }).restore.map(w => w.date), [WORK],
            'premise: without a start time, a write at 300 reads as older than a log saved at 400');
        const began = planUndo({ log: { ...late, startedAt: { seconds: 250 } }, recordsByName: new Map([[CEA.name, [under]]]) });
        assert.deepEqual([began.restore, began.kept], [[], [dayKey(CEA.name, WORK)]], 'written after the Save began: kept');
        // A clock that ran FAST puts the start after the log: the log's own time stands, so a write after the log is still since.
        const after = { ...under, createdAt: { seconds: 600 } };
        const fast = planUndo({ log: { ...late, startedAt: { seconds: 900 } }, recordsByName: new Map([[CEA.name, [after]]]) });
        assert.deepEqual([fast.restore, fast.kept], [[], [dayKey(CEA.name, WORK)]]);
        // An unreadable start is no start.
        for (const startedAt of [null, 'soon', { seconds: 0 }]) {
            const v = planUndo({ log: { ...late, startedAt }, recordsByName: new Map([[CEA.name, [under]]]) });
            assert.deepEqual(v.restore.map(w => w.date), [WORK], JSON.stringify(startedAt));
        }
    });

    test('LEAVE WRITTEN OVER AN ABSENCE GOES BACK TO THE ABSENCE: rewritten at its fixed id as Admin writes one, checked against the Save’s row', () => {
        const added = [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)];
        const log = { ...marked(added), fromAbsence: [dayKey(CEA.name, WORK), dayKey(CEA.name, REST)] };
        // WORK: a plain absence under it ('sick'). REST: an absence over a swapped shift, chained through ('shift'). WORK2: a plain add.
        const records = [own(WORK, { replacedType: 'sick' }), own(WORK2), own(REST, { replacedType: 'shift' })];
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
        assert.deepEqual(u.remove.map(r => r.date), [WORK2], 'a day not over an absence is deleted, as before');
        assert.deepEqual(u.reabsence.map(w => [w.kind, w.date, w.fixedId, w.shown, w.replaces]), [
            ['reabsence', WORK, manualOverrideId(CEA.name, WORK), records[0], []],
            ['reabsence', REST, manualOverrideId(CEA.name, REST), records[2], []]]);
        const absence = (/** @type {string} */ date, /** @type {string|null} */ replacedType) => ({ memberName: CEA.name, date, type: 'sick',
            value: 'SICK', note: '', source: 'manual', changedBy: 'B. Undoer', replacedType, leaveYear: null });
        assert.deepEqual(u.reabsence.map(w => w.fields), [absence(WORK, null), absence(REST, 'shift')],
            'the leave’s own “sick” is the absence itself and goes; a shift underneath is kept');
        assert.deepEqual([u.kept, u.gone, u.alreadyAbsent], [[], [], []]);
        // One a roster upload wrote still stands under the leave: taking the leave back is the whole of it. A different one is not it.
        const under = (/** @type {object} */ over = {}) => planUndo({ log, undoneBy: 'B. Undoer', recordsByName: new Map([[CEA.name, [records[2],
            rec(CEA, REST, 'sick', 'SICK', { id: 'upload', source: 'roster_import', replacedType: 'shift', ...over })]]]) });
        assert.deepEqual([under().uncover, under().reabsence], [[{ row: records[2], as: 'absence' }], []]);
        assert.deepEqual([under({ replacedType: undefined }).uncover, under({ source: 'manual' }).uncover], [[], []]);
    });

    test('…a day changed since is kept, one gone is gone, and a log with no fromAbsence takes every day back exactly as before', () => {
        const added = [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2), dayKey(CEA.name, REST)];
        const log = { ...marked(added), fromAbsence: added };
        const records = [own(WORK, { uploadId: undefined, createdAt: { seconds: 600 } }), own(REST, { changedBy: 'C. Manager', uploadId: undefined })];
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
        assert.deepEqual([u.reabsence, u.remove, u.kept, u.gone], [[], [], [dayKey(CEA.name, WORK), dayKey(CEA.name, REST)], [dayKey(CEA.name, WORK2)]]);
        const asBefore = planUndo({ log: marked(added), recordsByName: new Map([[CEA.name, [own(WORK), own(WORK2), own(REST)]]]), undoneBy: 'B. Undoer' });
        assert.deepEqual([asBefore.remove.map(r => r.date), asBefore.reabsence, asBefore.alreadyAbsent], [[WORK, WORK2, REST], [], []]);
    });

    test('AN ABSENCE AN EARLIER PRESS PUT BACK is already back — known by shape, since an absence carries no mark', () => {
        const log = { ...marked([dayKey(CEA.name, WORK)]), fromAbsence: [dayKey(CEA.name, WORK)] };
        const back = { id: manualOverrideId(CEA.name, WORK), memberName: CEA.name, date: WORK, type: 'sick', value: 'SICK', note: '',
            source: 'manual', changedBy: 'B. Undoer', createdAt: { seconds: 700 } };
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, [back]]]), undoneBy: 'B. Undoer' });
        assert.deepEqual([u.alreadyAbsent, u.reabsence, u.kept], [[dayKey(CEA.name, WORK)], [], []]);
        // Somebody else's absence, one older than the Save, one with a write beside it since, or a day not over an absence: kept.
        for (const [why, records, l] of /** @type {Array<[string, any[], any]>} */ ([
            ['another writer', [{ ...back, changedBy: 'C. Manager' }], log],
            ['before the Save', [{ ...back, createdAt: { seconds: 450 } }], log],
            ['a shift written beside it since', [back, rec(CEA, WORK, 'shift', '06:00-14:00', { createdAt: { seconds: 800 } })], log],
            ['not over an absence', [back], marked([dayKey(CEA.name, WORK)])]])) {
            const v = planUndo({ log: l, recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
            assert.deepEqual([v.alreadyAbsent, v.kept], [[], [dayKey(CEA.name, WORK)]], why);
        }
    });

    test('A REMOVED DAY THAT HAD REPLACED SOMETHING COMES BACK WITH IT: the log’s removedReplaced gives its replacedType (owner, 29 Nov 2026)', () => {
        const removed = [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)];
        const log = { ...marked([]), removed, removedReplaced: [`${dayKey(CEA.name, WORK)}|shift`] };
        const u = planUndo({ log, recordsByName: new Map(), undoneBy: 'B. Undoer' });
        assert.deepEqual(u.restore.map(w => [w.date, w.fields?.replacedType]), [[WORK, 'shift'], [WORK2, null]]);
        assert.deepEqual(u.restore[0].fields, { memberName: CEA.name, date: WORK, type: 'annual_leave', value: 'AL', note: '', source: 'manual',
            changedBy: 'B. Undoer', replacedType: 'shift', leaveYear: null }, 'everything else about the restore is as before');
        assert.deepEqual([u.restore[0].shown, u.restore[0].replaces], [null, []], 'and checked as before');
        // So a day put back over a swapped rest day costs a day again, as it did before the Save.
        const restRemoved = { ...marked([]), removed: [dayKey(CEA.name, REST)], removedReplaced: [`${dayKey(CEA.name, REST)}|shift`] };
        const back = planUndo({ log: restRemoved, recordsByName: new Map() }).restore.map(w => ({ id: w.fixedId, ...w.fields, createdAt: { seconds: 900 } }));
        assert.equal(consumesEntitlement(CEA, REST, winnersByDate(back, CEA.name)), true);
    });

    test('a removedReplaced entry that does not parse, or names a day not removed, is ignored: that day comes back plain, as from a log without one', () => {
        const removed = [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)];
        const asBefore = planUndo({ log: { ...marked([]), removed }, recordsByName: new Map() });
        assert.deepEqual(asBefore.restore.map(w => w.fields?.replacedType), [null, null], 'a log with no removedReplaced: every day plain');
        for (const removedReplaced of [[], ['nonsense'], [dayKey(CEA.name, WORK)], [`${dayKey(CEA.name, WORK)}|`], [`${dayKey(CEA.name, WORK)}|Shift!`],
            [`${dayKey(CEA.name, REST)}|shift`], [42, null, { a: 1 }], 'not a list', null]) {
            const u = planUndo({ log: /** @type {any} */ ({ ...marked([]), removed, removedReplaced }), recordsByName: new Map() });
            assert.deepEqual(u.restore, asBefore.restore, `ignored: ${JSON.stringify(removedReplaced)}`);
        }
        // A day named only there, and not in removed, is never put back.
        const u = planUndo({ log: { ...marked([]), removed: [], removedReplaced: [`${dayKey(CEA.name, WORK)}|shift`] }, recordsByName: new Map() });
        assert.deepEqual(u.restore, []);
    });

    test('LEAVE WRITTEN OVER A SHIFT GOES BACK TO THE SHIFT: rewritten at its fixed id, manual, by whoever undoes it, with no mark', () => {
        const added = [dayKey(CEA.name, WORK), dayKey(CEA.name, WORK2)];
        const log = { ...marked(added), fromShift: [`${dayKey(CEA.name, WORK)}|06:20-14:20`] };
        const records = [own(WORK, { replacedType: 'shift' }), own(WORK2)];
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
        assert.deepEqual(u.remove.map(r => r.date), [WORK2], 'a day not over a shift is deleted, as before');
        assert.deepEqual(u.reshift.map(w => [w.kind, w.date, w.fixedId, w.shown, w.replaces]),
            [['reshift', WORK, manualOverrideId(CEA.name, WORK), records[0], []]], 'checked against the Save’s leave row');
        assert.deepEqual(u.reshift[0].fields, { memberName: CEA.name, date: WORK, type: 'shift', value: '06:20-14:20', note: '', source: 'manual',
            changedBy: 'B. Undoer', replacedType: null, leaveYear: null });
        assert.deepEqual([u.reabsence, u.kept, u.gone, u.alreadyShift], [[], [], [], []]);
        // Changed since by anybody, it is kept; and a log with no fromShift takes every day back exactly as before.
        const changed = planUndo({ log, recordsByName: new Map([[CEA.name, [own(WORK, { uploadId: undefined, createdAt: { seconds: 600 } }), own(WORK2)]]]) });
        assert.deepEqual([changed.reshift, changed.kept], [[], [dayKey(CEA.name, WORK)]]);
        const asBefore = planUndo({ log: marked(added), recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
        assert.deepEqual([asBefore.remove.map(r => r.date), asBefore.reshift], [[WORK, WORK2], []]);
    });

    test('…BUT A ROSTER UPLOAD’S OWN SHIFT, STILL UNDER THE LEAVE, IS UNCOVERED — never written again over itself', () => {
        const log = { ...marked([dayKey(CEA.name, WORK)]), fromShift: [`${dayKey(CEA.name, WORK)}|06:20-14:20`] };
        const under = (/** @type {object} */ over = {}) => rec(CEA, WORK, 'shift', '06:20-14:20', { id: 'upload-shift', source: 'roster_import', ...over });
        const undo = (/** @type {any} */ below) => {
            const u = planUndo({ log, recordsByName: new Map([[CEA.name, [own(WORK, { replacedType: 'shift' }), below]]]), undoneBy: 'B. Undoer' });
            return [u.uncover.map(x => x.row.id), u.reshift.map(w => w.fields?.value), u.remove];
        };
        assert.deepEqual(undo(under()), [[manualOverrideId(CEA.name, WORK)], [], []]);
        // Another shift under it is not what the leave replaced: that was a hand-made one, so it is written back.
        assert.deepEqual(undo(under({ value: '14:00-22:00' })), [[], ['06:20-14:20'], []]);
        assert.deepEqual(undo(under({ source: 'manual', id: 'old-copy' })), [[], ['06:20-14:20'], []]);
    });

    test('a fromShift entry that does not parse, or whose value is not a timed shift, is no entry: that day is deleted, as before', () => {
        const added = [dayKey(CEA.name, WORK)];
        const records = [own(WORK, { replacedType: 'shift' })];
        // A value out of the rules' bounds (`TIMED_SHIFT`) too: its put-back would be refused (30 Nov 2026).
        for (const fromShift of [[], ['nonsense'], [dayKey(CEA.name, WORK)], [`${dayKey(CEA.name, WORK)}|`], [`${dayKey(CEA.name, WORK)}|SPARE`],
            [`${dayKey(CEA.name, WORK)}|25:00-26:00`], [`${dayKey(CEA.name, WORK)}|06:20-14:60`],
            [`${dayKey(CEA.name, WORK)}|6:20-14:20`], [`${dayKey(CEA.name, WORK)}|06:20-14:20 RDW`], [`${dayKey(CEA.name, WORK2)}|06:20-14:20`],
            [42, null, { a: 1 }], 'not a list', null]) {
            const u = planUndo({ log: /** @type {any} */ ({ ...marked(added), fromShift }), recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
            assert.deepEqual([u.remove.map(r => r.date), u.reshift], [[WORK], []], `no entry: ${JSON.stringify(fromShift)}`);
        }
    });

    test('A SHIFT AN EARLIER PRESS PUT BACK is already back — known by shape, since a shift carries no mark', () => {
        const log = { ...marked([dayKey(CEA.name, WORK)]), fromShift: [`${dayKey(CEA.name, WORK)}|06:20-14:20`] };
        const back = { id: manualOverrideId(CEA.name, WORK), memberName: CEA.name, date: WORK, type: 'shift', value: '06:20-14:20', note: '',
            source: 'manual', changedBy: 'B. Undoer', createdAt: { seconds: 700 } };
        const u = planUndo({ log, recordsByName: new Map([[CEA.name, [back]]]), undoneBy: 'B. Undoer' });
        assert.deepEqual([u.alreadyShift, u.reshift, u.kept], [[dayKey(CEA.name, WORK)], [], []]);
        for (const [why, records] of /** @type {Array<[string, any[]]>} */ ([
            ['another writer', [{ ...back, changedBy: 'C. Manager' }]],
            ['another time', [{ ...back, value: '14:00-22:00' }]],
            ['before the Save', [{ ...back, createdAt: { seconds: 450 } }]],
            ['a record written beside it since', [back, rec(CEA, WORK, 'sick', 'SICK', { createdAt: { seconds: 800 } })]]])) {
            const v = planUndo({ log, recordsByName: new Map([[CEA.name, records]]), undoneBy: 'B. Undoer' });
            assert.deepEqual([v.alreadyShift, v.kept], [[], [dayKey(CEA.name, WORK)]], why);
        }
    });

    test('a removed day the app could not now record leave on is not put back', () => {
        const sunday = (() => { for (let d = '2026-03-01'; ; d = plus(d, 1)) if (isSunday(d)) return d; })();
        const u = planUndo({ log: { ...marked([]), removed: [dayKey(CEA.name, sunday), 'not a key'] }, recordsByName: new Map() });
        assert.deepEqual([u.restore, u.kept], [[], []]);
    });
});

test('day keys round-trip, and anything else is not one', () => {
    assert.deepEqual(parseDayKey(dayKey('A. Example', '2026-03-02')), { name: 'A. Example', date: '2026-03-02' });
    assert.equal(parseDayKey('A. Example 2026-03-02'), null);
    // The WHOLE key and a name in it: an Undo acts on whatever a stored log's key names (break-it report, 25 Dec 2026).
    for (const not of ['A. Example|2026-03-02|06:20-14:20', 'A. Example|2026-03-021', '|2026-03-02']) assert.equal(parseDayKey(not), null, not);
    assert.equal(parseDayKey(/** @type {any} */ (null)), null);
});

describe('answers kept across a new check (30 Nov 2026): only for the same question, the same shift, and one of its own answers', () => {
    const absentAt = (/** @type {string} */ d) => rec(CEA, d, 'sick', 'SICK', { id: manualOverrideId(CEA.name, d) });
    const shiftAt = (/** @type {string} */ d, value = '06:20-14:20') => rec(CEA, d, 'shift', value, { id: manualOverrideId(CEA.name, d) });

    test('each question carries its kind — and a shift its value', () => {
        // WORK3 is a day the app is simply missing: added, never asked about, so it has no kind.
        const WORK3 = find(CEA, plus(WORK2, 1), timed);
        const person = compare(CEA, [leave(CEA, WORK), leave(CEA, WORK2), leave(CEA, REST), leave(CEA, WORK3)], [absentAt(WORK), shiftAt(WORK2)]);
        assert.deepEqual([stateOf(person, WORK3), questionsFor(person).includes(WORK3)], ['not-in-app', false], 'premise: a sheet day with no question');
        assert.deepEqual([...questionKinds(person)].sort(), [[REST, 'swap'], [WORK, 'absence'], [WORK2, 'shift|06:20-14:20']].sort(),
            'a day with no question has no kind, so no answer can be carried to it');
        assert.deepEqual(Object.keys(ANSWERS_BY_KIND).sort(), ['absence', 'replaced', 'shift', 'swap']);
    });

    // The card asks about unsaved work from the same list, so an answer that writes and is not on it could be lost unasked.
    test('WRITING_ANSWERS is exactly the answers a Save writes for', () => {
        const day = /** @type {Record<string, any>} */ ({
            swap: [REST, [leave(CEA, REST)], []], absence: [WORK, [leave(CEA, WORK)], [absentAt(WORK)]], shift: [WORK, [leave(CEA, WORK)], [shiftAt(WORK)]],
            replaced: [WORK, [leave(CEA, WORK2)], [rec(CEA, WORK, 'annual_leave', 'AL', { id: manualOverrideId(CEA.name, WORK), replacedType: 'shift' })]],
        });
        for (const [kind, all] of Object.entries(ANSWERS_BY_KIND)) {
            const [date, sheet, records] = day[kind], person = compare(CEA, sheet, records);
            assert.equal(questionKinds(person).get(date)?.split('|')[0], kind, `premise: a ${kind} question`);
            for (const a of all) {
                assert.equal(plan(person, records, { answers: new Map([[date, a]]) }).writes.some((/** @type {any} */ w) => w.date === date),
                    WRITING_ANSWERS.includes(a), `${kind}: ${a}`);
            }
        }
    });

    test('"Yes, leave" said of an absence does not carry to a shift recorded on the day since, nor to a different shift', () => {
        const before = compare(CEA, [leave(CEA, WORK)], [absentAt(WORK)]);
        const was = new Map([[WORK, 'leave']]);
        const wasKinds = questionKinds(before);
        const kept = carryAnswers({ kinds: questionKinds(before), was, wasKinds });
        assert.deepEqual([[...kept.answers], [...kept.kinds]], [[[WORK, 'leave']], [[WORK, 'absence']]], 'the same question: kept, with its kind, or the check after next would drop it');
        const nowShift = compare(CEA, [leave(CEA, WORK)], [shiftAt(WORK)]);
        assert.deepEqual([...carryAnswers({ kinds: questionKinds(nowShift), was, wasKinds }).answers], [], 'a shift since: a question never seen');
        // A shift answered, then changed to another time between checks.
        const early = compare(CEA, [leave(CEA, WORK)], [shiftAt(WORK, '06:20-14:20')]);
        const late = compare(CEA, [leave(CEA, WORK)], [shiftAt(WORK, '14:00-22:00')]);
        assert.deepEqual([...carryAnswers({ kinds: questionKinds(late), was, wasKinds: questionKinds(early) }).answers], [], 'another shift');
        assert.deepEqual([...carryAnswers({ kinds: questionKinds(early), was, wasKinds: questionKinds(early) }).answers], [[WORK, 'leave']]);
        // An answer with no kind recorded, or one that is not its kind's, is never kept.
        assert.deepEqual([...carryAnswers({ kinds: questionKinds(before), was }).answers], []);
        assert.deepEqual([...carryAnswers({ kinds: questionKinds(before), was: new Map([[WORK, 'swapped']]), wasKinds }).answers], []);
    });

    test('a kept answer plans exactly as a fresh one — and a dropped one leaves the day unanswered', () => {
        const nowShift = compare(CEA, [leave(CEA, WORK)], [shiftAt(WORK)]);
        const { answers } = carryAnswers({ kinds: questionKinds(nowShift), was: new Map([[WORK, 'leave']]),
            wasKinds: new Map([[WORK, 'absence']]) });
        const p = plan(nowShift, [shiftAt(WORK)], { answers });
        assert.deepEqual([p.writes, p.unanswered], [[], [WORK]], 'nothing is written over the shift on an answer given to an absence');
    });
});

describe('which year pays for a January day (owner, 22 Dec 2026)', () => {
    /** @type {any} */ const CEA = { name: 'A. Example', role: 'CEA', rosterType: 'main', currentWeek: 3 };   // due in on Boxing Day 2026
    const JAN = find(CEA, '2027-01-04', timed), JAN2 = find(CEA, plus(JAN, 1), timed), MARCH = find(CEA, '2027-03-01', timed);
    const compare27 = (/** @type {any[]} */ days, /** @type {any[]} */ records = []) => comparePerson({ person: sheetPerson(CEA), days, member: CEA, records,
        year: 2027, todayStr: '2026-12-22', firstDate: '2027-01-01', lastDate: '2027-12-31', clerksLastSaved: '2026-12-22T10:00:00Z' });
    const person = compare27([leave(CEA, JAN), leave(CEA, JAN2), leave(CEA, MARCH)]);
    /** @param {string[]} moved @param {any[]} [records] */
    const chosen = (moved, records = []) => plan(person, records, { leaveYears: new Map([JAN, JAN2, MARCH].map(d => [d, moved.includes(d) ? 2026 : 2027])) });
    const ask = (/** @type {any} */ p, /** @type {any[]} */ records = []) => januaryDays({ plan: p, member: CEA, records, year: 2027, todayStr: '2026-12-22' });
    /** @param {any} p */
    const paidBy = p => Object.fromEntries(p.writes.map((/** @type {any} */ w) => [w.date, w.fields.leaveYear]));
    /** Working days of 2026 booked as leave until `n` are left. @param {number} n */
    const leaving = n => {
        const out = []; let from = '2026-02-02';
        const left = () => alPosition({ overrides: out, member: CEA, year: 2026, todayStr: '2026-12-22' }).remaining ?? 0;
        while (left() > n) { const d = find(CEA, from, timed); out.push(AL(CEA, d)); from = plus(d, 1); }
        assert.equal(left(), n, 'premise');
        return out;
    };

    test('unsaid, a day is the sheet’s own year’s; chosen, it is written as last year’s — and only a January day can be', () => {
        assert.deepEqual(paidBy(chosen([])), { [JAN]: null, [JAN2]: null, [MARCH]: null });
        assert.deepEqual(paidBy(chosen([JAN, MARCH])), { [JAN]: 2026, [JAN2]: null, [MARCH]: null });
        const j = ask(chosen([JAN]));
        assert.deepEqual([j?.prev, j?.dates, j?.moved, j?.open], [2026, [JAN, JAN2], [JAN], true]);
        assert.equal(ask(chosen([]))?.left, /** @type {number} */ (j?.left) + 1, 'the moved day costs last year one');
    });
    test('no more days than last year has left (leave-year.js, decision 3)', () => {
        const one = leaving(1);
        assert.equal(ask(chosen([], one), one)?.open, true);
        assert.deepEqual([ask(chosen([JAN], one), one)?.left, ask(chosen([JAN], one), one)?.open], [0, false]);
    });
    test('…but with none left, the day in lieu for a worked Boxing Day pays for one more, and only one', () => {
        const worked = [...leaving(0), rec(CEA, '2026-12-26', 'shift', '13:30-21:00')];
        assert.deepEqual([ask(chosen([], worked), worked)?.left, ask(chosen([], worked), worked)?.open], [0, true]);
        assert.deepEqual([ask(chosen([JAN], worked), worked)?.left, ask(chosen([JAN], worked), worked)?.open], [0, false]);
    });
    test('a day charged to last year while it had room, or by the sheet itself, goes back to its own year once last year has none: the latest first', () => {
        const capped = (/** @type {string[]} */ moved, /** @type {number} */ n) => {
            const records = leaving(n);
            return paidBy(withinLastYear({ plan: chosen(moved, records), member: CEA, records, year: 2027, todayStr: '2026-12-22' }));
        };
        assert.deepEqual([capped([JAN, JAN2], 2)[JAN2], capped([JAN, JAN2], 1), capped([JAN, JAN2], 0)],
            [2026, { [JAN]: 2026, [JAN2]: null, [MARCH]: null }, { [JAN]: null, [JAN2]: null, [MARCH]: null }]);
        // Joined with the new year: there is no figure to judge the sheet's own charge by, so it stands.
        const joiner = { ...CEA, startDate: new Date(2027, 0, 1) };
        assert.equal(paidBy(withinLastYear({ plan: chosen([JAN]), member: joiner, records: [], year: 2027, todayStr: '2026-12-22' }))[JAN], 2026);
    });
    test('nothing is asked with no January day to add: none on the sheet, or every one already in the app', () => {
        assert.equal(ask(plan(compare27([leave(CEA, MARCH)]), [])), null);
        const held = [AL(CEA, JAN)];
        assert.equal(ask(plan(compare27([leave(CEA, JAN)], held), held), held), null, 'a day the app holds is moved in Admin');
        // A stored leave rewritten only to record its swap keeps the year it has: that is not a day being added.
        const rest = find(CEA, '2027-01-04', resting), stored = [AL(CEA, rest)];
        const swap = plan(compare27([leave(CEA, rest)], stored), stored, { answers: new Map([[rest, 'swapped']]) });
        assert.deepEqual(swap.writes.map((/** @type {any} */ w) => w.kind), ['swap'], 'premise');
        assert.equal(ask(swap, stored), null);
        assert.equal(ask(planPerson({ person, records: [], confirmed: false, changedBy: ADMIN })), null);
        // Joined with the new year: last year has no allowance to spend, and a day already charged to it is still shown.
        const joined = (/** @type {any} */ p) => januaryDays({ plan: p, member: { ...CEA, startDate: new Date(2027, 0, 1) }, records: [], year: 2027, todayStr: '2026-12-22' });
        assert.deepEqual([joined(chosen([])), joined(chosen([JAN]))?.moved], [null, [JAN]]);
    });
    test('a day named only on a closed slot is last year’s until it is chosen otherwise, and agrees once saved', () => {
        const slot = leave(CEA, JAN, { foundIn: 'slot-comment', countedBySheet: false, leaveYear: 2026 });
        const p = plan(compare27([slot]), [], { leaveYears: new Map([[JAN, 2026]]) });
        assert.deepEqual(paidBy(p), { [JAN]: 2026 });
        assert.equal(stateOf(compare27([slot], recordsAfter([], p)), JAN), 'match');
        const other = plan(compare27([slot]), [], { leaveYears: new Map([[JAN, 2027]]) });
        assert.equal(stateOf(compare27([slot], recordsAfter([], other)), JAN), 'other-year', 'charged to 2027, it differs from the sheet and says so');
    });
});

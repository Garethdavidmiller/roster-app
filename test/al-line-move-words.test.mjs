// @lane hygiene
// The words of the "Booked leave on a new line" card (al-line-move-words.js). Every person here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movingWords, headline, holidayWords, allowanceWords, movePills, saveWords, savedWords, keptWords, undoAsk, undoneWords,
    changedWords, clerksList, KIND_WORDS, tileDates } from '../al-line-move-words.js';
import { dayLabel } from '../al-leave-words.js';

const NAME = 'Z. Invented';
const move = (more = {}) => ({ name: NAME, from: '2027-01-17', holidays: [], add: [], back: [], costs: [], marked: [], held: [], beside: [], left: [], leaving: [], years: [], ...more });
const record = (added, removed, more = {}) => ({ id: 'r', memberName: NAME, moveFrom: '2027-01-17', savedBy: 'A. Clerkson', appVersion: '1',
    added: added.map(d => `${NAME}|${d}`), removed: removed.map(d => `${NAME}|${d}`), removedReplaced: [], removedYears: [], ...more });

test('who is moving, and how many need a look', () => {
    const on = (name, from) => ({ name, from });
    assert.equal(movingWords([on('A', '2027-01-17')]), '1 person on a new line from Sun 17 January 2027.');
    assert.equal(movingWords([on('A', '2027-02-07'), on('B', '2027-01-17'), on('C', '2027-01-17')]), '3 people on a new line, from Sun 17 January 2027 and Sun 7 February 2027.');
    assert.equal(movingWords([on('A', '2027-01-17'), on('A', '2027-02-07')]), '1 person on a new line, from Sun 17 January 2027 and Sun 7 February 2027.', 'two moves, one person');
    assert.equal(headline(1, 4), '1 person has leave to put right, out of 4.');
    assert.equal(headline(2, 4), '2 people have leave to put right, out of 4.');
    assert.equal(headline(0, 4), 'Nothing left to put right for the 4 people moving.');
    assert.equal(headline(0, 1), 'Nothing left to put right for the person moving.');
});

test('a person: the holiday, the allowance either side, and the pills', () => {
    assert.equal(holidayWords({ start: '2027-02-08', end: '2027-02-08' }), dayLabel('2027-02-08'));
    assert.equal(holidayWords({ start: '2027-02-08', end: '2027-02-12' }), 'Mon 8 February 2027 to Fri 12 February 2027');
    assert.equal(allowanceWords(move({ add: [{}], years: [{ year: 2026, before: 1, after: 1 }, { year: 2027, before: 14, after: 12 }, { year: 2028, before: null, after: null }] })),
        '2026: 1 day left, no change · 2027: 12 days left, was 14', 'a year with no known allowance is not guessed');
    assert.equal(allowanceWords(move({ years: [{ year: 2026, before: 1, after: 1 }, { year: 2027, before: 14, after: 13 }] })),
        '2026: 1 day left · 2027: 13 days left, was 14', 'nothing to press, and the line itself took a day: only the year it moved says so');
    assert.equal(allowanceWords(move({ add: [{}], years: [{ year: 2026, before: 1, after: 0 }, { year: 2027, before: 1, after: -2 }] })),
        '2026: 0 days left, was 1 · 2027: 2 days over allowance, was 1', 'over, never a minus; the last day used is not over');
    assert.equal(allowanceWords(move({ back: ['a'], years: [{ year: 2027, before: -2, after: -1 }] })), '2027: 1 day over allowance, was 2 over allowance');
    assert.equal(tileDates(['2027-02-10', '2027-02-11'], false), 'Wed 10 Feb and Thu 11 Feb');
    assert.equal(tileDates(['2027-02-10'], true), 'Wed 10 February 2027');
    for (const [kind, say] of Object.entries(KIND_WORDS)) assert.notEqual(say(1), say(2), `${kind} agrees with how many`);
    // A marked day is asked about, ticked or not; it is never also counted as coming back.
    assert.deepEqual(movePills(move({ add: [{}], back: ['a', 'b'], marked: ['b'], held: ['c'], beside: ['d'], costs: ['e'] })).map(p => p.text),
        ['1 day to add', '1 day to give back', '1 day to ask about', '3 days to mention']);
    assert.deepEqual(movePills(move({ add: [{}], leaving: ['x', 'b'], marked: ['b'] })).map(p => p.text), ['2 days to add', '1 day to ask about'], 'unticked, a day is still one the move upset');
    assert.deepEqual(movePills(move()), []);
});

test('the button says what it will do, and the receipts what was done', () => {
    assert.equal(saveWords(move({ add: [{}, {}], back: ['a'] })), 'Add 2 days and give back 1 day for Z. Invented');
    assert.equal(saveWords(move({ back: ['a', 'b'] })), 'Give back 2 days for Z. Invented');
    assert.equal(saveWords(move()), 'Nothing to save');
    assert.equal(saveWords(move({ add: [{}, {}], back: ['a'], leaving: ['b'] })), 'Add 2 days, give back 1 day and leave 1 day as it is for Z. Invented');
    assert.equal(saveWords(move({ leaving: ['a', 'b'] })), 'Leave 2 days as they are for Z. Invented');
    assert.equal(savedWords(NAME, record(['2027-02-10'], [], { left: ['x'] })), 'Saved for Z. Invented: 1 day added and 1 day left as it is.');
    assert.match(undoAsk(record([], [], { left: ['x'] })), /^No leave changes for Z\. Invented\. The card asks again about the day left as it is\.$/);
    assert.deepEqual(undoneWords({ undone: [], restored: [], kept: [] }, NAME, 2), ['Undone for Z. Invented: 2 days to look at again.']);
    assert.equal(savedWords(NAME, record(['2027-02-10'], [])), 'Saved for Z. Invented: 1 day added.');
    assert.equal(keptWords(record(['2027-02-10'], ['2027-02-12']), new Date(2026, 11, 22)), 'Tue 22 December 2026, by A. Clerkson: 1 day added and 1 day given back.');
    assert.match(undoAsk(record(['2027-02-10'], ['2027-02-12'])), /1 day of leave taken off and 1 day put back\. A day changed since is left alone\.$/);
    assert.match(undoAsk(record([], ['2027-02-12'])), /goes back to how it was before: 1 day put back\./, 'a day given back is a change to undo');
    assert.match(undoAsk(record(['2027-02-10'], [], { left: ['x', 'y'] })), /left alone\. The card asks again about the 2 days left as they are\.$/);
    assert.deepEqual(undoneWords({ undone: [`${NAME}|2027-02-10`], restored: [], kept: [`${NAME}|2027-02-12`] }, NAME),
        ['Undone for Z. Invented: 1 day of leave taken off.', 'Left alone, because it has changed since: Fri 12 February 2027.']);
    assert.deepEqual(undoneWords({ undone: [], restored: [], kept: ['x|2027-02-12'] }, NAME), ['Every one of those days has been changed since, so nothing was undone.']);
    assert.match(changedWords(NAME, ['2027-02-10']), /^Nothing was saved for Z\. Invented\. Wed 10 February 2027 changed after the check/);
    assert.match(changedWords(NAME, []), /A day changed after/);
});

test('the clerks’ list: each person once, in date order, and a day added then given back is not on it', () => {
    const newest = record(['2027-03-01'], ['2027-02-10']), oldest = record(['2027-02-10', '2027-02-09'], ['2027-02-12']);
    const other = { ...record([], ['2027-02-08']), memberName: 'A. Placeholder', removed: ['A. Placeholder|2027-02-08'] };
    assert.equal(clerksList([newest, other, oldest]), [
        'A. Placeholder (new line from Sun 17 January 2027)', 'Take off: Mon 8 February 2027', '',
        'Z. Invented (new line from Sun 17 January 2027)', 'Write in: Tue 9 February 2027, Mon 1 March 2027', 'Take off: Fri 12 February 2027'].join('\n'));
    assert.equal(clerksList([record(['2027-03-01'], []), record([], ['2027-03-01'])]), '', 'put back where it was: nothing to tell them');
    // Records come newest first. The heading names the line they are on NOW, not one they have since left.
    assert.match(clerksList([record(['2027-03-02'], [], { moveFrom: '2027-02-28' }), record(['2027-02-09'], [])]),
        /^Z\. Invented \(new line from Sun 28 February 2027\)\n/);
});

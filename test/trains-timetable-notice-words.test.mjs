// @lane hygiene
/**
 * trains-timetable-notice-words.test.mjs — the words of the Calendar's notices about the new timetable
 * (timetable-notice-words.js) at the edges the notices themselves never reach, and the App Notices records they keep.
 * Run: node scripts/run-tests.mjs test/trains-timetable-notice-words.test.mjs
 *
 * Each day of the countdown and the launch, and the wiring, are calendar-notices.test.mjs's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timetableCountdownWords, TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD } from '../timetable-notice-words.js';

const CHANGE = new Date(2026, 11, 13);   // local midnight, Sunday 13 December 2026

// The countdown stops on 12 December, so these are reached only by a notice kept open past its day — and then it must not
// say the timetable is still a day away (Trains audit, 15 Dec 2026: 0 and fewer days said "starts tomorrow").
test('the countdown on the day and after says what is true then, never "starts tomorrow"', () => {
    assert.equal(timetableCountdownWords(new Date(2026, 11, 12, 23, 59).getTime(), CHANGE), 'The new timetable starts tomorrow');
    for (const [h, m] of [[0, 0], [12, 0], [23, 59]]) {
        assert.equal(timetableCountdownWords(new Date(2026, 11, 13, h, m).getTime(), CHANGE), 'The new timetable starts today', `13 Dec ${h}:${m}`);
    }
    for (const day of [14, 15, 31]) {
        assert.equal(timetableCountdownWords(new Date(2026, 11, day, 9).getTime(), CHANGE), 'The new timetable is now running', `${day} Dec`);
    }
    assert.equal(timetableCountdownWords(new Date(2026, 11, 6, 9).getTime(), CHANGE), '7 days until the new timetable');
});

test('App Notices lists three records about the timetable, each with a title of its own', () => {
    const records = [TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD];
    assert.equal(new Set(records.map(r => r.title)).size, records.length, records.map(r => r.title).join(' / '));
    assert.equal(TIMETABLE_LAUNCH_RECORD.title, 'The new timetable started on Sunday 13 December');
    // Kept 180 days: words that stay true after the day, never a "today", "now", "soon" or a count of days.
    for (const r of records) assert.doesNotMatch(`${r.title} ${r.body}`, /\btoday\b|\bnow\b|\bsoon\b|tomorrow|\bstarts on\b|\d+ days\b/i, r.id);
});

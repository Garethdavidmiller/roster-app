// @lane hygiene
/**
 * trains-timetable-notice-words.test.mjs — the App Notices records the Calendar's three retired notices about the new
 * timetable left behind (timetable-notice-words.js). The notices and their day-by-day words were retired on 20 Dec 2026;
 * the records stay, listed for 180 days and corrected on every load (calendar-notices.test.mjs block 14).
 * Run: node scripts/run-tests.mjs test/trains-timetable-notice-words.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD } from '../timetable-notice-words.js';

test('App Notices lists three records about the timetable, each with a title of its own', () => {
    const records = [TIMETABLE_SOON_RECORD, TIMETABLE_COUNTDOWN_RECORD, TIMETABLE_LAUNCH_RECORD];
    assert.equal(new Set(records.map(r => r.title)).size, records.length, records.map(r => r.title).join(' / '));
    assert.equal(TIMETABLE_LAUNCH_RECORD.title, 'The new timetable started on Sunday 13 December');
    // `reviseArchivedNotice` finds a device's record by its id, so the ids and dates the notices archived under stay put.
    assert.deepEqual(records.map(r => [r.id, r.section, r.date]), [['timetable-soon-2026', 'Trains', '16 Nov 2026'],
        ['timetable-countdown-2026', 'Trains', '8 Dec 2026'], ['timetable-launch-2026', 'Trains', '13 Dec 2026']]);
    // Kept 180 days: words that stay true after the day, never a "today", "now", "soon" or a count of days.
    for (const r of records) assert.doesNotMatch(`${r.title} ${r.body}`, /\btoday\b|\bnow\b|\bsoon\b|tomorrow|\bstarts on\b|\d+ days\b/i, r.id);
});

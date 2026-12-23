#!/usr/bin/env node
// @ts-check
/**
 * notices.mjs — `npm run notices`: every one-time notice, which are live today, and until when. Read from the rows
 * themselves (calendar-notice-list.js, admin-notice.js, paycalc-notice.js), so there is no table to keep.
 */
import '../test-fixtures/firebase-in-node.mjs';

/** Each page's list: its file, and the name it exports. @type {Record<string, [string, string]>} */
const PAGES = { Calendar: ['calendar-notice-list.js', 'CALENDAR_NOTICES'], Admin: ['admin-notice.js', 'LEAVE_NOTICE'], Pay: ['paycalc-notice.js', 'PREMIUM_NOTICE'] };
const { dayHasPassed } = await import('../notice-archive.js');

const rows = [];
for (const [page, [file, name]] of Object.entries(PAGES)) {
    for (const n of /** @type {import('../notice-card.js').Notice[]} */ ([(await import(`../${file}`))[name]].flat())) {
        const state = dayHasPassed(n.lastDay) ? 'over' : Date.now() < n.starts.getTime() ? 'to come' : 'LIVE';
        rows.push({ page, state, from: n.record.date, to: n.lastDay, title: n.record.title, 'who for': n.theirs ?? 'every member', 'App Notices id': n.record.id });
    }
}
console.table(rows);

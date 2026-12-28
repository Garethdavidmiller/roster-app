#!/usr/bin/env node
// @ts-check
/**
 * notices.mjs — `npm run notices`: every one-time notice, which are live today, and until when. Read from the rows
 * themselves (calendar-notice-list.js, admin-notice.js, paycalc-notice.js), so there is no table to keep.
 */
import '../test-fixtures/firebase-in-node.mjs';

/** Each page's list: its file, the name it exports, and who it is for where the page asks rather than the row. @type {Record<string, [string, string, string?]>} */
const PAGES = { Calendar: ['calendar-notice-list.js', 'CALENDAR_NOTICES'], Admin: ['admin-notice.js', 'LEAVE_NOTICE', 'a member with a 2027 allowance'],
    Pay: ['paycalc-notice.js', 'PREMIUM_NOTICE', 'a member with a 2025/26 payslip, its premium not confirmed'] };
const { dayHasPassed } = await import('../notice-archive.js');
const { runsOf } = await import('../notice-card.js');

const rows = [];
for (const [page, [file, name, who]] of Object.entries(PAGES)) {
    for (const n of /** @type {import('../notice-card.js').Notice[]} */ ([(await import(`../${file}`))[name]].flat().flatMap(runsOf))) {
        const state = dayHasPassed(n.lastDay) ? 'over' : Date.now() < n.starts.getTime() ? 'to come' : 'LIVE';
        rows.push({ page, state, from: n.record.date, to: n.lastDay, title: n.record.title, 'who for': n.theirs ?? who ?? 'every member', 'App Notices id': n.record.id });
    }
}
console.table(rows);

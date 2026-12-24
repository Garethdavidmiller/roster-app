'use strict';

/**
 * functions/pay-reminder.js — WHO the four-weekly pay reminder reaches, and the targeted send. WHEN is documents.js
 * (`sendPayReminderNotification`).
 *
 * ── CEA AND CES MEMBERS, NOBODY ELSE (owner decision) ──
 * The Pay Calculator prices only the grades `gradeForRole` (roster-data.js) knows; a Dispatcher's or manager's tap
 * would land on the card saying it does not cover their pay (.claude/rules/paycalc.md invariant 13). So it is a
 * TARGETED send, by owner uid.
 *
 * The audience is the SERVER-owned roster's `cea` and `ces` lists (roster-members.json), never a request.
 * documents-endpoints.test.mjs takes its expected audience from `gradeForRole`, so pricing another grade on the client
 * without adding it here fails a test.
 *
 * FAILS CLOSED, per member and as a whole: a member whose account cannot be resolved is skipped, and `sendTargetedPush`
 * sends nothing at all for no uids — never "everyone".
 */

const { getAuth } = require('firebase-admin/auth');
const { nameToEmail } = require('./roster-parse-helpers');
const { buildPushPayload } = require('./push-notices');
const { setupWebPush, sendTargetedPush } = require('./push');
const { isMembersOwnAccount } = require('./admin-recipients');

/** The roster-members.json keys the reminder is addressed to — `gradeForRole`'s non-null answers. */
const PAY_REMINDER_GRADES = Object.freeze(['cea', 'ces']);

/**
 * The names the pay reminder is addressed to. A grade with no list is logged, not guessed.
 * @param {Record<string, any>|null|undefined} roster  roster-members.json
 * @returns {string[]}
 */
function payReminderMembers(roster) {
    const names = PAY_REMINDER_GRADES.flatMap((grade) => {
        if (roster && Array.isArray(roster[grade])) return roster[grade];
        console.warn(`[payReminder] the server roster has no "${grade}" list — its members are not reminded`);
        return [];
    });
    return [...new Set(names.filter((n) => typeof n === 'string' && n))];
}

/**
 * A member's Auth uid, only from their own enabled account (`isMembersOwnAccount`). Any failure is `null`, and that
 * member is skipped.
 * @param {string} name
 * @returns {Promise<string|null>}
 */
async function uidForMember(name) {
    try {
        const user = await getAuth().getUserByEmail(nameToEmail(name));
        return isMembersOwnAccount(user, name) ? user.uid : null;
    } catch (_) {
        return null;
    }
}

/**
 * Send the reminder for `payday`. The deep link carries ?payday=YYYY-MM-DD so the Pay Calculator opens on the right
 * period. `STAFF_SITE_URL` keeps its name on purpose: sw-asset-check.test.mjs finds a call-time deep link by that
 * spelling, and checks its page is one the service worker will open.
 * @param {{ payday: Date, roster: Record<string, any>, vapidPrivate: any,
 *           vapidPublic: string, STAFF_SITE_URL: string }} o
 * @returns {Promise<number>} subscriptions that accepted it
 */
async function sendPayReminder({ payday, roster, vapidPrivate, vapidPublic, STAFF_SITE_URL }) {
    // The caller builds payday at NOON UTC from London calendar parts, so the UTC date is the London date.
    const paydayISO = payday.toISOString().slice(0, 10);
    const paydayDay = payday.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Europe/London' });
    const paydayFmt = payday.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' });

    const names = payReminderMembers(roster);
    const uids  = (await Promise.all(names.map(uidForMember))).filter(/** @returns {u is string} */ (u) => Boolean(u));

    setupWebPush(vapidPrivate, vapidPublic);
    // The longest month, September, still fits the 80-character body.
    const accepted = await sendTargetedPush(buildPushPayload({
        feature:  'pay',
        headline: `Pay cut-off today — payday ${paydayDay}`,
        body:     `Shifts up to today are paid on ${paydayFmt}. Tap to open the Pay Calculator.`,
        url:      `${STAFF_SITE_URL}/paycalc.html?payday=${paydayISO}`,
    }), uids, '[payReminder]');
    console.log(`[payReminder] Pay reminder for payday ${paydayISO} — ${uids.length} of ${names.length} CEA/CES member(s) resolved, ${accepted} subscription(s) accepted`);
    return accepted;
}

module.exports = { PAY_REMINDER_GRADES, sendPayReminder };

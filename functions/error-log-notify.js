'use strict';

/**
 * functions/error-log-notify.js — tell the ADMIN's devices when new entries have reached the Error Log. documents.js
 * runs it every fifteen minutes (`sendErrorLogNotification`). The RULES are ./error-log-notice.js; this file reads,
 * sends and keeps the record.
 *
 * ── A SCHEDULE, NOT A TRIGGER ON EACH ENTRY ──
 * Every signed-in member writes `clientErrors`, so with a trigger somebody filling the log would add a function call to
 * each write. A check every fifteen minutes costs the same whatever arrives.
 *
 * ── WHO IS TOLD ──
 * The MASTER ADMIN only: roster-members.json `roles.master` (owner decision). Never another admin, or a manager.
 * The rule every admin notice shares: ./admin-recipients.js. No account left sends nothing.
 *
 * ── THE RECORD: errorLogNotice/state ──
 *   announcedThrough  the timestamp of the last entry a notice that REACHED a device covered (rule 2).
 *                     The entry's OWN Timestamp, never one rebuilt from milliseconds: Firestore keeps
 *                     microseconds, so a rounded line would find the same entry "new" every hour for ever.
 *   lastAttemptAt     when the last notice was attempted (rule 1).
 *
 * One edge the line cannot close: a write still committing during a check can carry a time just before an entry the
 * check saw, and the line passes it uncounted. The notice still goes, so it can undercount, never stay silent.
 *
 * Server only: firestore.rules refuses every client read and write of `errorLogNotice`.
 */

const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { resolveRosterAuthConfig } = require('./account-rules');
const { enabledAdminUids } = require('./admin-recipients');
const { buildPushPayload } = require('./push-notices');
const { setupWebPush, sendTargetedPush } = require('./push');
const { noticeDue, summariseNewEntries, noticeWords, NOTICE_SCAN_LIMIT } = require('./error-log-notice');

/** @param {any} t a Firestore Timestamp, or anything else @returns {number|null} */
const toMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);
/** The record as the pure rule reads it. @param {any} data */
const asState = (data) => (data ? { announcedThroughMs: toMs(data.announcedThrough), lastAttemptMs: toMs(data.lastAttemptAt) } : null);

/**
 * One check: seed the record, wait out the hour, or count what is new and tell the admin.
 * @param {{ vapidPrivate: any, vapidPublic: string, STAFF_SITE_URL: string, roster: any, now?: () => number }} o
 * @returns {Promise<{ outcome: 'seeded'|'wait'|'nothing new'|'all resolved'|'claimed elsewhere'|'sent'|'unreached', accepted?: number }>}
 */
async function notifyAdminOfErrorLog({ vapidPrivate, vapidPublic, STAFF_SITE_URL, roster, now = Date.now }) {
    const db = getFirestore();
    const ref = db.collection('errorLogNotice').doc('state');
    const snap = await ref.get();
    const state = snap.exists ? snap.data() : null;
    const due = noticeDue(asState(state), now());
    // `!state` is already 'seed'; spelt out for the type checker.
    if (due === 'seed' || !state) {
        // Rule 6. `set`, not a merge: a record missing its line starts again whole.
        await ref.set({ announcedThrough: FieldValue.serverTimestamp(), lastAttemptAt: null });
        console.log('[errorLog] first check: the line starts now, and nothing is sent');
        return { outcome: 'seeded' };
    }
    if (due === 'wait') return { outcome: 'wait' };

    const page = await db.collection('clientErrors')
        .where('timestamp', '>', state.announcedThrough)
        .orderBy('timestamp')
        .limit(NOTICE_SCAN_LIMIT + 1)
        .get();
    const summary = summariseNewEntries(page.docs.map((d) => d.data()));
    if (summary.examined === 0) return { outcome: 'nothing new' };
    // The entry's own Timestamp (the header).
    const through = page.docs[summary.examined - 1].data().timestamp;
    const words = noticeWords(summary);
    if (!words) {
        // Rule 3: every new entry is already resolved. Never look at them again.
        await ref.update({ announcedThrough: through });
        return { outcome: 'all resolved' };
    }

    // Rule 1, asked again INSIDE a transaction that stamps the attempt, so only one of two overlapping checks rings the
    // phone.
    const claimed = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(ref);
        if (noticeDue(asState(fresh.exists ? fresh.data() : null), now()) !== 'look') return false;
        tx.update(ref, { lastAttemptAt: FieldValue.serverTimestamp() });
        return true;
    });
    if (!claimed) return { outcome: 'claimed elsewhere' };

    const cfg = resolveRosterAuthConfig(roster);
    const uids = await enabledAdminUids(cfg.error ? [] : cfg.master, '[errorLog]');
    let accepted = 0;
    if (uids.length > 0) {
        setupWebPush(vapidPrivate, vapidPublic);
        accepted = await sendTargetedPush(buildPushPayload({
            feature:  'errorLog',
            headline: words.headline,
            body:     words.body,
            url:      `${STAFF_SITE_URL}/operations.html#error-log`,
        }), uids, '[errorLog]');
    }
    console.log(`[errorLog] ${summary.errors} error(s), ${summary.slowSaves} slow save(s)${summary.more ? `, more than ${NOTICE_SCAN_LIMIT} in all` : ''}; ${accepted} device(s) accepted`);
    // Rule 2: only a notice that reached a device moves the line.
    if (accepted > 0) {
        await ref.update({ announcedThrough: through });
        return { outcome: 'sent', accepted };
    }
    console.warn('[errorLog] the notice reached no device: the same entries are counted again in an hour');
    return { outcome: 'unreached', accepted: 0 };
}

module.exports = { notifyAdminOfErrorLog };

'use strict';

/**
 * functions/overtime-purge.js — the one part of Overtime Availability still deployed: the retention purge.
 *
 * The Overtime page was ARCHIVED on 4 December 2026 (owner): its page, its five endpoints, the daily creator and
 * the rules module were removed, and the last commit that held them is named in
 * docs/archive/OVERTIME_AVAILABILITY.md, with how to bring them back. The answers the beta stored are personal
 * data with a retention promise (91 days after each week's Saturday), so this purge stays until the last of them
 * has gone, about mid-March 2027. Then this file, its export in index.js and its test go too
 * (docs/MAINTENANCE_CALENDAR.md). Moved verbatim from functions/overtime.js.
 *
 * FIRESTORE DOES NOT CASCADE: a parent removed alone orphans every participant, submission and revision beneath
 * it, so the purge descends and deletes the parent LAST.
 */

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { getFirestore } = require('firebase-admin/firestore');
const { REGION } = require('./region');

/** Collection root. */
const WINDOWS = 'overtimeWindows';

/** A stored instant (a Timestamp, epoch ms or a Date) as epoch ms, else 0. @param {number|Date|{ toMillis: () => number }|null|undefined} v @returns {number} */
function toMillis(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    if (v instanceof Date) return v.getTime();
    return typeof v.toMillis === 'function' ? v.toMillis() : 0;
}

/**
 * Is the retention purge armed to DELETE, or still only reporting? A DATE (owner, 19 Sep 2026), deliberately
 * ten days after the first window expires (21 Nov), so ten runs log real windows first. Fails CLOSED, and
 * must be asked **per invocation, never at module load** — a warm instance outlives the date.
 * docs/archive/OVERTIME_AVAILABILITY.md → Retention.
 * @param {number} [nowMs] injected so this is testable without a clock
 * @returns {boolean}
 */
const PURGE_ARMS_AT = Date.UTC(2026, 11, 1);   // 1 Dec 2026 — ten days of real dry runs first
function purgeArmedAt(nowMs = Date.now()) {
    return Number.isFinite(nowMs) && nowMs >= PURGE_ARMS_AT;
}

/**
 * Build the scheduled purge.
 * @param {{ purgeArmed?: boolean | (() => boolean) }} [deps]  does it delete (`purgeArmedAt`), or only report
 * @returns {{ purgeExpiredOvertimeWindows: ReturnType<typeof onSchedule> }}
 */
function buildOvertimePurge({ purgeArmed = false } = {}) {
    /**
     * Is the retention purge allowed to DELETE, or only report? Built disarmed; it arms ITSELF (`index.js`
     * passes `purgeArmedAt`) and gates ONE statement, so the log describes what the armed run does. A
     * dependency, so a test drives both sides. RESOLVED PER RUN (a warm instance outlives the date) and
     * threaded into `purgeWindow`; a plain boolean is accepted for tests.
     * @param {boolean | (() => boolean)} flag
     */
    const resolveArmed = (flag) => (typeof flag === 'function' ? flag() === true : flag === true);

    const db = () => getFirestore();

    // ── purgeExpiredOvertimeWindows (scheduled) ─────────────────────────────────────────────────

    /**
     * How many expired windows one run will clear. Not a safety valve — a bound.
     *
     * The backlog is at most one window per week, so a handful per run keeps up while each invocation
     * stays small enough to finish. Whatever it does not reach is LOGGED, never silently left.
     */
    const MAX_PURGE_WINDOWS_PER_RUN = 5;

    /**
     * Delete windows past their retention. Daily, 04:00 Europe/London (the hour it ran beside the daily
     * creator, archived with the page).
     *
     * FIRESTORE DOES NOT CASCADE: a parent removed alone orphans every participant, submission and revision
     * beneath it. So it descends: revisions → submission heads → participants → the parent LAST. An
     * interrupted run leaves a window still expired and still selected by tomorrow's run. Since the archive
     * no client or endpoint reads these documents, so this is the only thing that ever touches them.
     * Tested through the real export in test/index-endpoints.test.mjs.
     */
    const purgeExpiredOvertimeWindows = onSchedule(
        { schedule: '0 4 * * *', timeZone: 'Europe/London', region: REGION },
        async () => {
            const nowMs = Date.now();
            const armed = resolveArmed(purgeArmed);
            let snap;
            try {
                snap = await db().collection(WINDOWS).get();
            } catch (err) {
                console.error('[purgeExpiredOvertimeWindows] could not list windows — standing down:', err);
                return;
            }

            const expired = snap.docs
                .filter(d => toMillis(d.data().retentionUntil) > 0
                    && toMillis(d.data().retentionUntil) <= nowMs)
                .sort((a, b) => (a.id < b.id ? -1 : 1));   // oldest first
            if (!expired.length) {
                console.log(`[purgeExpiredOvertimeWindows] nothing expired${armed ? '' : ' (dry run)'}`);
                return;
            }
            const take = expired.slice(0, MAX_PURGE_WINDOWS_PER_RUN);
            const left = expired.length - take.length;

            for (const doc of take) {
                try {
                    const counts = await purgeWindow(doc.ref, armed);
                    console.log(`[purgeExpiredOvertimeWindows] ${doc.id}: `
                        + `${counts.revisions} revisions, ${counts.submissions} submissions, `
                        + `${counts.participants} participants, 1 window`
                        + `${armed ? ' — DELETED' : ' — would delete (dry run)'}`);
                } catch (err) {
                    // One bad week must not abandon the rest, and it must not be reported as done.
                    console.error(`[purgeExpiredOvertimeWindows] ${doc.id} failed:`, err);
                }
            }
            if (left) {
                console.log(`[purgeExpiredOvertimeWindows] ${left} more expired `
                    + `${left === 1 ? 'window' : 'windows'} left for the next run`);
            }
        });

    /**
     * Walk one window bottom-up, counting everything and deleting it only when armed.
     *
     * The counts are returned so the dry run and the armed run report identical figures from the
     * identical traversal — never a separate "estimate" pass.
     * @param {import('firebase-admin/firestore').DocumentReference} ref the window document
     * @param {boolean} armed whether to actually delete — passed IN, never re-read, so one run's
     *   decision governs both its log line and its deletes even if the clock crosses the arming
     *   date mid-run
     * @returns {Promise<{revisions:number, submissions:number, participants:number}>}
     */
    async function purgeWindow(ref, armed) {
        const counts = { revisions: 0, submissions: 0, participants: 0 };
        /** @type {import('firebase-admin/firestore').DocumentReference[]} */
        const doomed = [];

        const subs = await ref.collection('submissions').get();
        for (const sub of subs.docs) {
            const revs = await sub.ref.collection('revisions').select().get();
            counts.revisions += revs.size;
            for (const r of revs.docs) doomed.push(r.ref);
        }
        counts.submissions = subs.size;
        for (const sub of subs.docs) doomed.push(sub.ref);

        const parts = await ref.collection('participants').select().get();
        counts.participants = parts.size;
        for (const p of parts.docs) doomed.push(p.ref);

        // The parent goes LAST: reverse the order and an interruption orphans the tree.
        doomed.push(ref);

        if (armed) {
            // Batched, well under the 500-operation cap; a partial commit is harmless — whatever
            // survives is still expired and still selected tomorrow.
            for (let i = 0; i < doomed.length; i += 400) {
                const batch = db().batch();
                for (const d of doomed.slice(i, i + 400)) batch.delete(d);
                await batch.commit();
            }
        }
        return counts;
    }
    return { purgeExpiredOvertimeWindows };
}

module.exports = { buildOvertimePurge, purgeArmedAt, PURGE_ARMS_AT };

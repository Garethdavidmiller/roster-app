'use strict';

/**
 * functions/huddle-retention.js — how long a Daily Huddle is kept, and what its clean-up may delete. Called by
 * `ingestHuddle` at the end of every upload; it owns no endpoint.
 *
 * ── IT MUST DELETE ONLY WHAT IT SELECTED ──
 * The stale-Huddle query is a snapshot, so deleting everything under the date's prefix would let an upload for the same
 * date, landing in between, keep its new document and lose its file. So each document is re-read inside a transaction
 * and left alone if a replacement has moved its `storagePath`, and only THAT version's object is deleted, by name, as
 * `pruneOldDocs` (doc-retention.js) does. Anything else under the date goes only through `sweepHuddleOrphans`, which an
 * upload in flight cannot reach.
 *
 * It REQUIRES no Firebase SDK: Firestore, the bucket and the London clock are passed in, so a test's fakes always reach
 * it.
 */

const { parseStrictIsoDate } = require('./roster-parse-helpers');
const { fieldsOf } = require('./caught');

// Months of Huddle history kept. Circulars and newsletters keep 6 (doc-retention.js); Huddles are daily, so 3 is
// enough.
const HUDDLE_RETENTION_MONTHS = 3;

/**
 * An object younger than this is never swept as an orphan: the ingest saves the FILE first and the metadata after, and
 * in between the file is named by nothing. A day is far longer than any request can run.
 */
const HUDDLE_ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The "YYYY-MM-DD" before which a Huddle is pruned: `months` calendar months before the London date. The day is clamped
 * to the target month's last day: a bare `setMonth` overflows on a month-end run (31 May → "31 Feb" → 3 Mar) and
 * deletes Huddles dated 28 Feb–2 Mar early. LONDON's calendar date, because a bare `new Date()` on UTC Cloud Run puts
 * the cutoff a day out during BST.
 * The SAME algorithm as `sixMonthCutoffISO` (storage-utils.js), copied because CommonJS cannot import the browser
 * module; doc-retention.test.mjs holds the two equal.
 * @param {{year: number, month: number, day: number}} ldn  month 0-based, as `nowInLondon` returns it
 * @param {number} [months]  a parameter only so the parity test can ask for 6
 * @returns {string}
 */
function huddleCutoffISO({ year, month, day }, months = HUDDLE_RETENTION_MONTHS) {
    const tm = month - months;
    const daysInTargetMonth = new Date(year, tm + 1, 0).getDate();
    const cutoff = new Date(year, tm, Math.min(day, daysInTargetMonth));
    return `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
}

/**
 * Is this a file of `date`'s own Huddle? A record's `storagePath` is asked before its object is deleted, so a corrupted
 * one can never reach another date's file, or another folder's.
 * @param {string} date  a validated YYYY-MM-DD @param {unknown} path @returns {path is string}
 */
function isFileOfDate(date, path) {
    return typeof path === 'string' && path.startsWith(`huddles/${date}`);
}

/**
 * Delete Huddle docs, and their Storage objects, older than HUDDLE_RETENTION_MONTHS. Firestore first, then Storage: a
 * partial failure then leaves an orphaned object (invisible to staff), never a doc pointing at a deleted file. What it
 * may delete, and why only that: this file's header.
 * @param {string} excludeDate  The date just written — never pruned even if the clock is odd.
 * @param {{ db: any, bucket: any, nowInLondon: () => {year: number, month: number, day: number} }} deps
 * @returns {Promise<void>}
 */
async function pruneOldHuddles(excludeDate, { db, bucket, nowInLondon }) {
    const cutoffISO = huddleCutoffISO(nowInLondon());
    const stale  = await db.collection('huddles').where('date', '<', cutoffISO).get();
    if (stale.empty) return;

    await Promise.allSettled(stale.docs.map(async (/** @type {import('firebase-admin/firestore').QueryDocumentSnapshot} */ docSnap) => {
        if (docSnap.id === excludeDate) return;
        // Re-validate before anything DESTRUCTIVE: every object path below is a prefix of the id, so a truncated id
        // (e.g. "2026-07") would widen the sweep to a whole month.
        if (!parseStrictIsoDate(docSnap.id)) {
            console.warn(`[pruneOldHuddles] Skipping doc with a non-date id (not swept): ${docSnap.id}`);
            return;
        }
        // …and the document must BE the date it was selected by: the query reads the `date` field, everything below
        // deletes by the id, and a server write passes no rule holding the two equal. A current id with an old `date`
        // would lose a current Huddle and its file.
        const data = docSnap.data() || {};
        if (data.date !== docSnap.id) {
            console.warn(`[pruneOldHuddles] Skipping ${docSnap.id}: its date field ${JSON.stringify(data.date)} is not its id (not swept)`);
            return;
        }
        const selected = data.storagePath ?? null;   // the version this sweep chose
        // If the doc delete fails or stands down, nothing in Storage is touched.
        let removed;
        try {
            removed = await db.runTransaction(async (/** @type {import('firebase-admin/firestore').Transaction} */ tx) => {
                const cur = await tx.get(docSnap.ref);
                if (!cur.exists) return false;                                          // already gone
                if (((cur.data() || {}).storagePath ?? null) !== selected) return false; // replaced under us
                tx.delete(docSnap.ref);
                return true;
            });
        } catch (e) {
            console.error(`[pruneOldHuddles] Firestore delete ${docSnap.id} failed (Storage NOT swept):`, fieldsOf(e).message);
            return;
        }
        if (!removed) {
            console.log(`[pruneOldHuddles] ${docSnap.id} changed since the query — left alone`);
            return;
        }
        // THE VERSION SELECTED, BY NAME, and only one of this date's own.
        if (isFileOfDate(docSnap.id, selected)) {
            await bucket.file(selected).delete().catch((/** @type {unknown} */ e) =>
                console.warn(`[pruneOldHuddles] Storage delete ${selected} failed (orphaned):`, fieldsOf(e).message));
        }
        try {
            await sweepHuddleOrphans(bucket, db, docSnap.id, Date.now());
        } catch (e) {
            console.warn(`[pruneOldHuddles] Orphan sweep for ${docSnap.id} failed (no later run returns to this date; Operations → Document links counts what it left):`, fieldsOf(e).message);
        }
    }));
    console.log(`[pruneOldHuddles] Pruned huddles older than ${cutoffISO}`);
}

/**
 * Reclaim the objects of one pruned date that no document names: an EARLIER version the ingest failed to clean up, and
 * legacy `<date>.<ext>` names. An object goes only when BOTH hold: it is older than HUDDLE_ORPHAN_MIN_AGE_MS, which no
 * upload in flight can be; and the date's document, read AFTER listing, does not name it. One of unknown age is kept: a
 * stray file costs storage, a deleted live one is a broken link.
 * @param {import('@google-cloud/storage').Bucket} bucket @param {import('firebase-admin/firestore').Firestore} db @param {string} date a validated YYYY-MM-DD @param {number} nowMs
 * @returns {Promise<void>}
 */
async function sweepHuddleOrphans(bucket, db, date, nowMs) {
    const [files] = await bucket.getFiles({ prefix: `huddles/${date}` });
    if (!files.length) return;
    const live = await db.collection('huddles').doc(date).get();
    const livePath = live.exists ? (live.data() || {}).storagePath : null;
    await Promise.all(files.map(async (/** @type {import('@google-cloud/storage').File} */ f) => {
        if (f.name === livePath) return;
        const created = Date.parse((f.metadata && f.metadata.timeCreated) || '');
        if (!Number.isFinite(created) || nowMs - created < HUDDLE_ORPHAN_MIN_AGE_MS) return;
        await f.delete().catch((/** @type {unknown} */ e) => console.warn(`[pruneOldHuddles] Storage delete ${f.name} failed (orphaned):`, fieldsOf(e).message));
    }));
}

module.exports = { pruneOldHuddles, isFileOfDate, sweepHuddleOrphans, huddleCutoffISO, HUDDLE_ORPHAN_MIN_AGE_MS };

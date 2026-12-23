'use strict';

/**
 * functions/huddle-retention.js — how long a Daily Huddle is kept, and what its clean-up may delete.
 * Called by `ingestHuddle` (huddle-ingest.js) at the end of every upload; it owns no endpoint.
 *
 * ── IT MUST DELETE ONLY WHAT IT SELECTED ────────────────────────────────────────────────────────
 *
 * The stale-Huddle query is a snapshot, so deleting everything under the date's prefix would let an
 * upload for the same date, landing in between, keep its new document and lose its file: a Huddle
 * pointing at nothing. So each document is re-read inside a transaction and left alone if a
 * replacement has moved its `storagePath`, and only THAT version's object is deleted, by name — the
 * shape `pruneOldDocs` (doc-retention.js) has for Circulars and Newsletters. Anything else under the
 * date goes only through `sweepHuddleOrphans`, which an upload in flight cannot reach.
 *
 * It REQUIRES no Firebase SDK: Firestore, the bucket and the London clock are passed in, so the
 * test's fakes (which documents-endpoints.test.mjs swaps between builds) always reach it.
 */

const { parseStrictIsoDate } = require('./roster-parse-helpers');
const { fieldsOf } = require('./caught');

// Months of Huddle history kept. Circulars and newsletters keep 6 (pruneOldDocs, doc-retention.js);
// Huddles are daily and less referenced after the day, so 3 is enough.
const HUDDLE_RETENTION_MONTHS = 3;

/**
 * An object younger than this is never swept as an orphan: it may belong to an upload that is still
 * writing its document — the ingest saves the FILE first and the metadata after, seconds apart, and in
 * between the file is named by nothing. A day is far longer than any request can run.
 */
const HUDDLE_ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The "YYYY-MM-DD" before which a Huddle is pruned: `months` calendar months before the London date.
 * The day is clamped to the target month's last day — a bare `setMonth(getMonth() - N)` overflows on a
 * month-end run (31 May → "31 Feb" → 3 Mar) and deletes Huddles dated 28 Feb–2 Mar three days early.
 * It takes the LONDON calendar date (`nowInLondon`): Huddle dates are London dates, and a bare
 * `new Date()` on UTC Cloud Run would put the cutoff a day out during BST (midnight–1am London).
 * The SAME algorithm as `sixMonthCutoffISO` (storage-utils.js, the browser's 6-month prune), copied
 * because CommonJS cannot import the browser module; doc-retention.test.mjs holds the two equal (E5).
 * @param {{year: number, month: number, day: number}} ldn  month 0-based, as `nowInLondon` returns it
 * @param {number} [months]  HUDDLE_RETENTION_MONTHS; a parameter only so the parity test can ask for 6
 * @returns {string}
 */
function huddleCutoffISO({ year, month, day }, months = HUDDLE_RETENTION_MONTHS) {
    const tm = month - months;
    const daysInTargetMonth = new Date(year, tm + 1, 0).getDate();
    const cutoff = new Date(year, tm, Math.min(day, daysInTargetMonth));
    return `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
}

/**
 * Delete Huddle Firestore docs (and their Storage objects) older than HUDDLE_RETENTION_MONTHS. Each
 * huddle doc's ID is its "YYYY-MM-DD" date and the same value is stored in the `date` field, so a
 * string range query on `date` finds the stale ones (ISO date strings sort lexicographically the same
 * as chronologically) — and a document whose two disagree is skipped, never swept. Firestore is
 * deleted first, then Storage — a partial failure leaves an orphaned Storage object (invisible to
 * staff) rather than a Firestore doc pointing at a deleted file (a user-facing broken link). What it
 * may delete, and why only that: this file's header.
 *
 * @param {string} excludeDate  The date just written — never pruned even if the clock is odd.
 * @param {{ db: any, bucket: any, nowInLondon: () => {year: number, month: number, day: number} }} deps
 *        Firestore, the default bucket, and the TZ-independent London calendar date (index.js).
 * @returns {Promise<void>}
 */
async function pruneOldHuddles(excludeDate, { db, bucket, nowInLondon }) {
    const cutoffISO = huddleCutoffISO(nowInLondon());
    const stale  = await db.collection('huddles').where('date', '<', cutoffISO).get();
    if (stale.empty) return;

    await Promise.allSettled(stale.docs.map(async (/** @type {import('firebase-admin/firestore').QueryDocumentSnapshot} */ docSnap) => {
        if (docSnap.id === excludeDate) return;
        // Defensive re-validation before anything DESTRUCTIVE: every object path below is checked to sit
        // under `huddles/<id>`, so a malformed/truncated id (e.g. "2026-07") would widen that to a whole
        // month. No current write path can produce one (huddle ids are the strict YYYY-MM-DD date,
        // doc-id === the `date` field), but a hand-created or corrupted doc must never widen it.
        // parseStrictIsoDate enforces the exact format + a real calendar date.
        if (!parseStrictIsoDate(docSnap.id)) {
            console.warn(`[pruneOldHuddles] Skipping doc with a non-date id (not swept): ${docSnap.id}`);
            return;
        }
        // …and the document must BE the date it was selected by. The query reads the `date` field and
        // everything below deletes by the id; the rules hold a browser's write to the two being equal,
        // but a server write passes no rule, so a document whose field named an old date under a current id
        // would take a current Huddle, and its file, with it.
        const data = docSnap.data() || {};
        if (data.date !== docSnap.id) {
            console.warn(`[pruneOldHuddles] Skipping ${docSnap.id}: its date field ${JSON.stringify(data.date)} is not its id (not swept)`);
            return;
        }
        const prefix   = `huddles/${docSnap.id}`;
        const selected = data.storagePath ?? null;   // the version this sweep chose
        // Firestore FIRST — a partial failure must leave a harmless orphan, never a doc pointing at a
        // deleted file. If the doc delete fails or stands down, nothing in Storage is touched.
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
        // THE VERSION SELECTED, BY NAME — and only one under this date's own prefix, so a corrupted
        // `storagePath` can never reach another date's file.
        if (typeof selected === 'string' && selected.startsWith(prefix)) {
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
 * Reclaim the objects of one pruned date that no document names: an EARLIER version a failed read left
 * behind (the ingest's targeted clean-up needs the previous path, and that read is not fatal), and the
 * legacy `<date>.<ext>` names. A plain prefix sweep can delete a replacement upload's file, because an
 * upload saves its file before its document and in between nothing names it. So an object goes only
 * when BOTH hold: it is older than HUDDLE_ORPHAN_MIN_AGE_MS,
 * which no upload in flight can be; and the date's document, read AFTER listing, does not name it. An
 * object whose age is unknown is kept — a stray file costs storage, a deleted live one is a broken link.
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

module.exports = { pruneOldHuddles, sweepHuddleOrphans, huddleCutoffISO, HUDDLE_ORPHAN_MIN_AGE_MS };

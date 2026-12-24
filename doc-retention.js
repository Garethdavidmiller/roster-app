// @ts-check
/**
 * doc-retention.js — the six-month sweep behind Circular and Newsletter uploads.
 *
 * The only DESTRUCTIVE operation the browser performs on shared data. Every Firebase handle is INJECTED so
 * `doc-retention.test.mjs` can drive it in Node against a stale-delete race and a clock months fast.
 *
 * ── THE TWO RULES THAT MATTER ──
 * **The clock must be the server's.** A cut-off from `new Date()` would let one admin device running months fast
 * delete current documents. No server time, no sweep: retention is housekeeping and runs again on the next upload.
 *
 * **Delete only what you read.** A re-upload for a date between the query and the delete would have its FRESH
 * metadata destroyed and its file orphaned. So each delete re-reads inside a transaction and stands down if the
 * storage path moved.
 *
 * The right long-term home is a scheduled Cloud Function, where the time is trusted (KNOWN_LIMITATIONS → document
 * retention).
 */

import { sixMonthCutoffISO, legacyDocPath } from './storage-utils.js';

/**
 * Delete a collection's documents (and their Storage files) whose `date` is over 6 months old. Fire-and-forget after
 * an upload. Each is deleted independently. Firestore first, Storage only on success, so a partial failure leaves an
 * orphaned file nobody sees rather than a document whose link is a 404.
 * @param {string}   collectionName - 'circulars' or 'newsletters'
 * @param {string}   excludeDate    - the date just uploaded, skipped so an old issue filed late is not pruned at once
 * @param {object}   storage
 * @param {Function} refFn          - Storage `ref`
 * @param {Function} deleteObject   - Storage `deleteObject`
 * @param {{ db: any, doc: Function, getDoc: Function, collection: Function, query: Function,
 *          where: Function, getDocs: Function, runTransaction: Function }} fs
 * @returns {Promise<void>}
 */
export async function pruneOldDocs(collectionName, excludeDate, storage, refFn, deleteObject, fs) {
    // TRUSTED TIME (the header's first rule): the document just written carries a server `uploadedAt`, so read it
    // back.
    let serverNow;
    try {
        const anchor = await fs.getDoc(fs.doc(fs.db, collectionName, excludeDate));
        serverNow = anchor.exists() ? /** @type {import('firebase/firestore').DocumentData|undefined} */ (anchor.data())?.uploadedAt?.toDate?.() : null;
    } catch (e) {
        console.warn(`[pruneOldDocs] ${collectionName} could not read a server time — skipping:`, /** @type {{ code?: string }|null|undefined} */ (e)?.code);
        return;
    }
    if (!serverNow) {
        console.warn(`[pruneOldDocs] ${collectionName} no server timestamp to anchor the cutoff — skipping`);
        return;
    }
    const cutoffStr = sixMonthCutoffISO(serverNow);
    const q = fs.query(fs.collection(fs.db, collectionName), fs.where('date', '<', cutoffStr));
    const snap = await fs.getDocs(q);
    await Promise.all(snap.docs
        .filter(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => d.id !== excludeDate)
        .map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ async d => {
            // legacyDocPath: for documents from before `storagePath` existed. documents-client.js's cleanup reads the
            // same rule, so the two deciders of "which old object do we delete" cannot drift.
            const _docData    = d.data() || {};
            const storagePath = _docData.storagePath ?? legacyDocPath(collectionName, d.id, _docData.fileType);
            try {
                // The header's second rule: re-read, and stand down if the path has moved.
                const removed = await fs.runTransaction(fs.db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
                    const ref  = fs.doc(fs.db, collectionName, d.id);
                    const cur  = await tx.get(ref);
                    if (!cur.exists()) return false;                       // already gone
                    const now  = cur.data() || {};
                    const curPath = now.storagePath ?? legacyDocPath(collectionName, d.id, now.fileType);
                    if (curPath !== storagePath) return false;             // replaced under us — leave it
                    tx.delete(ref);
                    return true;
                });
                if (!removed) {
                    console.log(`[pruneOldDocs] ${collectionName} ${d.id} changed since the query — left alone`);
                    return;
                }
                await deleteObject(refFn(storage, storagePath))
                    .catch(/** @param {unknown} e */ e => console.warn(`[pruneOldDocs] ${collectionName} Storage delete ${d.id}:`, e));
            } catch (/** @param {any} e */ e) {
                console.error(`[pruneOldDocs] ${collectionName} Firestore delete ${d.id}:`, e);
            }
        }));
}

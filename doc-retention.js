// @ts-check
/**
 * doc-retention.js — the six-month sweep behind Circular and Newsletter uploads.
 *
 * ── WHY IT IS ITS OWN MODULE ───────────────────────────────────────────────────────────
 * The only DESTRUCTIVE operation the browser performs on shared data, so it must be testable: inside
 * `firebase-client.js` (which imports the SDK from gstatic and cannot load in Node) it had no test, and an
 * external audit found two defects in it by reading. Every Firebase handle is INJECTED, so
 * `doc-retention.test.mjs` drives the sweep against fakes — replaying the stale-delete interleaving, and a
 * clock months fast, neither reachable from a browser test.
 *
 * ── THE TWO RULES THAT MATTER ───────────────────────────────────────────────────────────────────
 * **The clock must be the server's.** A cutoff from `new Date()` is a deletion driven by whichever admin
 * device uploaded; one running months fast silently takes months of current documents (the hazard that had
 * the Link Designer bin's automatic purge disarmed). No server time, no sweep: retention is housekeeping and
 * runs again on the next upload.
 *
 * **Delete only what you read.** The query is a snapshot, and a re-upload for one of those dates between the
 * query and the delete would destroy the FRESH metadata while the cleanup removed the stale object — the
 * document gone and a newer file orphaned. Each delete re-reads inside a transaction and stands down if the
 * storage path has moved.
 *
 * The right long-term home is a scheduled Cloud Function, where the time is trusted by construction — the
 * shape `purgeExpiredOvertimeWindows` has. This makes the existing path safe rather than pretending it is finished.
 */

import { sixMonthCutoffISO, legacyDocPath } from './storage-utils.js';

/**
 * Delete Firestore documents (and matching Storage files) for a collection whose `date` field is older than 6
 * months. Called fire-and-forget after each successful upload to cap collection growth.
 *
 * Each document is deleted independently — one failure does not abort the rest. Firestore first, Storage only
 * on success, so a partial failure leaves an orphaned Storage file (invisible to users) rather than a
 * Firestore doc with a broken storageUrl (a user-facing 404).
 * @param {string}   collectionName - 'circulars' or 'newsletters'
 * @param {string}   excludeDate    - Date string of the just-uploaded doc to skip — prevents
 *                                    immediately pruning a historical correction (date > 6 months old)
 * @param {object}   storage        - Firebase Storage instance
 * @param {Function} refFn          - Firebase Storage `ref` function
 * @param {Function} deleteObject   - Firebase Storage `deleteObject` function
 * @param {{ db: any, doc: Function, getDoc: Function, collection: Function, query: Function,
 *          where: Function, getDocs: Function, runTransaction: Function }} fs
 *                                  - the Firestore handles, injected so this is testable in Node
 * @returns {Promise<void>}
 */
export async function pruneOldDocs(collectionName, excludeDate, storage, refFn, deleteObject, fs) {
    // TRUSTED TIME (the header's first rule). The doc we just wrote carries a server `uploadedAt`; reading it
    // back costs one read and needs no new infrastructure. Unreadable or missing → SKIP: retention is
    // housekeeping and runs again on the next upload. The right long-term home is a scheduled Function
    // (KNOWN_LIMITATIONS → document retention).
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
    // The month-underflow-safe 6-month cutoff lives in storage-utils.js so it can be unit-tested.
    const cutoffStr = sixMonthCutoffISO(serverNow);
    const q = fs.query(fs.collection(fs.db, collectionName), fs.where('date', '<', cutoffStr));
    const snap = await fs.getDocs(q);
    await Promise.all(snap.docs
        .filter(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => d.id !== excludeDate)
        .map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ async d => {
            // legacyDocPath is the fallback for documents from before `storagePath` existed — it honours the
            // doc's own fileType (default 'pdf'), the same one rule the upload engine's own cleanup reads
            // (documents-client.js), so the two deciders of "which old object do we delete" cannot drift.
            const _docData    = d.data() || {};
            const storagePath = _docData.storagePath ?? legacyDocPath(collectionName, d.id, _docData.fileType);
            try {
                // DELETE ONLY WHAT WE READ (the header's second rule): re-read, and stand down if the path has moved.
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

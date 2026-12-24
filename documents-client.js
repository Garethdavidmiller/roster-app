// @ts-check
/**
 * documents-client.js — the browser's side of the three date-keyed document collections (Daily Huddle · Weekly Retail
 * Circular · Marylebone Newsletter).
 *
 * **A live document must never point at a file that is not there.** An upload writes to Storage and Firestore with no
 * transaction across them, so:
 * · the file is signature-checked BEFORE anything is written (no renamed non-PDF behind a trusted link);
 * · the new object goes to a VERSIONED path, so the old file stays readable until Firestore commits;
 * · a failed `setDoc` rolls the new object back ONLY when the failure is definite. A retriable final error is
 *   commit-AMBIGUOUS: an orphaned file is recoverable, a 404 behind the Huddle button is not;
 * · a retriable failure RESOLVES BY READING, never a blind re-issue (`resolveUploadCommit`): `deadline-exceeded` can
 *   follow a commit, and a blind retry can overwrite a competing upload's reference;
 * · when that READ fails we write NOTHING: reported unconfirmed, both systems left exactly as they are.
 *
 * ── THE SDK'S OWN RE-SEND: REFUSED BY THE RULES, AND READ BACK HERE ──
 * On reconnecting, hours later, the SDK can re-send the first `setDoc`; if Operations → Document links moved the
 * record to a new key meanwhile, that would put the old link back. (A transaction would recognise its own write but
 * cannot wait offline.) Two halves, neither enough alone:
 * · firestore.rules refuses a browser write that keeps `storagePath` and changes `storageUrl`
 *   (`linkChangesOnlyWithFile`);
 * · that refusal reaches THIS `setDoc` as `permission-denied` although it committed, so a refusal is read back from
 *   the SERVER (`settleRefusal`) and judged by `resolveUploadCommit`: our path live → success; read fails →
 *   `upload/unconfirmed`, nothing undone; otherwise the refusal stands and the new file is rolled back. Nothing is
 *   written again after a refusal.
 * Not reached: a re-send after ANOTHER upload replaced the record. Document links → Check counts such a record, and
 * re-uploading that date mends it.
 *
 * A factory with every handle INJECTED: firebase-client.js re-exports these, so importing `db` back would be a cycle,
 * and it must load in Node, where a fake `setDoc` can throw `deadline-exceeded` — the highest-risk, least reachable
 * code here. The ambiguous-commit decision is `upload-commit.js`, the sweep `doc-retention.js`; this owns the
 * sequence.
 */

import { SIGNED_OUT_CODE } from './claim-retry.js';

/** Codes that warrant a single retry: transient service unavailability only. @type {Set<string|undefined>} */
const RETRIABLE_FIRESTORE_CODES = new Set(['unavailable', 'deadline-exceeded', 'internal']);

/** What `latestIn` throws when only an empty cache answered. */
const CACHE_ONLY_EMPTY = 'documents/cache-only-empty';

/**
 * Check a file's leading bytes match its declared type (PDF `%PDF-`, DOCX `PK\x03\x04`), as the server's
 * `fileSignatureMatches` does (`functions/roster-parse-helpers.js`). **Fails CLOSED**: unreadable or under 5 bytes
 * cannot be genuine.
 * @param {File}         file
 * @param {'pdf'|'docx'} expectedType the type derived from the filename
 * @returns {Promise<void>} throws `Error('SIGNATURE_MISMATCH')` when invalid or unreadable
 */
export async function assertFileSignature(file, expectedType) {
    let bytes;
    try {
        bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    } catch {
        throw new Error('SIGNATURE_MISMATCH'); // fail CLOSED
    }
    if (bytes.length < 5) throw new Error('SIGNATURE_MISMATCH');
    // %PDF-
    const isPdfSig = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 &&
                     bytes[3] === 0x46 && bytes[4] === 0x2D;
    // PK\x03\x04 (DOCX is a ZIP)
    const isZipSig = bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04;
    if (expectedType === 'pdf'  && !isPdfSig) throw new Error('SIGNATURE_MISMATCH');
    if (expectedType === 'docx' && !isZipSig) throw new Error('SIGNATURE_MISMATCH');
}


/**
 * The lazily imported Storage SDK's handles.
 * @typedef {{
 *   storage: import('firebase/storage').FirebaseStorage,
 *   ref: typeof import('firebase/storage').ref,
 *   uploadBytes: typeof import('firebase/storage').uploadBytes,
 *   getDownloadURL: typeof import('firebase/storage').getDownloadURL,
 *   deleteObject: typeof import('firebase/storage').deleteObject,
 * }} StorageSdk
 */

/**
 * Build the document-collection client from injected Firebase handles.
 * @param {object} deps
 * @param {import('firebase/firestore').Firestore} deps.db
 * @param {Record<string,string>} deps.collections   COLLECTIONS (huddles/circulars/newsletters)
 * @param {any} deps.fs                        the Firestore functions, as destructured below
 * @param {() => Promise<StorageSdk>} deps.getStorageSdk
 * @param {(uploadBytes:any, ref:any, file:any, meta:any) => Promise<any>} deps.uploadBytesWithClaimRetry
 * @param {object} deps.utils                  the pure path/type helpers
 * @param {(f:any)=>boolean} deps.utils.isDocxUpload
 * @param {(t:'pdf'|'docx')=>string} deps.utils.uploadMimeType
 * @param {(c:string,d:string,t?:string)=>string} deps.utils.legacyDocPath
 * @param {(c:string,d:string,id:string,t:string)=>string} deps.utils.versionedDocPath
 * @param {(a:any)=>string} deps.resolveUploadCommit  the pure ambiguous-commit verdict
 * @param {(...a:any[])=>Promise<any>} deps.pruneOldDocs  the six-month sweep
 * @param {(p: Promise<any>) => Promise<any>} [deps.guardCommit]  stop waiting on a commit whose account has gone
 * @param {(ms:number)=>Promise<void>} [deps.sleep]   the pause before re-reading; tests pass an instant one
 * @returns {{
 *   uploadHuddle: (date:string, file:any, uploadedBy:string, htmlContent?:string|null) => Promise<string>,
 *   uploadCircular: (date:string, file:any, uploadedBy:string) => Promise<string>,
 *   uploadNewsletter: (date:string, file:any, uploadedBy:string) => Promise<string>,
 *   getLatestCircular: () => Promise<any>,
 *   getLatestNewsletter: () => Promise<any>,
 *   getLatestHuddle: () => Promise<any>,
 *   getHuddleFiledOn: (date:string) => Promise<any>,
 *   subscribeToLatestHuddle: (onData:Function, onError:Function) => Function,
 * }}
 */
export function buildDocumentClient({
    db, collections, fs, getStorageSdk, uploadBytesWithClaimRetry,
    utils, resolveUploadCommit, pruneOldDocs,
    sleep = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms)),
    // claim-retry.js abandonOnSignOut in production; identity by default for the replay tests.
    guardCommit = (/** @type {Promise<any>} */ p) => p,
}) {
    const {
        doc, getDoc, getDocFromServer, setDoc, collection, query, where, orderBy, limit,
        getDocs, onSnapshot, runTransaction, serverTimestamp,
    } = fs;
    const { isDocxUpload, uploadMimeType, legacyDocPath, versionedDocPath } = utils;

    /**
     * The upload engine behind all three collections: read the old storagePath → write a VERSIONED Storage object →
     * getDownloadURL → setDoc (resolved by reading on a retriable code or a refusal) → roll back only on a DEFINITE
     * non-commit → delete the superseded object after commit. The header argues each step; do not reorder them.
     * @param {string} collectionName  Firestore collection AND Storage folder prefix
     * @param {string} date            "YYYY-MM-DD", also the Firestore doc id
     * @param {File}   file            PDF or Word (.docx)
     * @param {string} uploadedBy
     * @param {{ extraFields?: Record<string, any>, postCommit?: (sdk: any) => void, logTag?: string }} [opts]
     * @returns {Promise<string>} the permanent tokenised download URL
     */
    async function transactionalUpload(collectionName, date, file, uploadedBy, opts = {}) {
        const { extraFields = {}, postCommit, logTag = collectionName } = opts;
        // By extension OR the docx MIME, matching the accept predicate (isDocxFile): an Android picker may give no
        // .docx in the name, and the file would then be refused as an invalid PDF.
        const fileType = isDocxUpload(file) ? 'docx' : 'pdf';
        await assertFileSignature(file, fileType);   // before Storage
        // Set the MIME explicitly: Android may report a .docx as a zip or octet-stream, which the Storage
        // content-type rule can refuse.
        const mimeType = uploadMimeType(fileType);
        const { storage, ref, uploadBytes, getDownloadURL, deleteObject } = await getStorageSdk();

        // legacyDocPath takes the OLD document's fileType, so a PDF↔DOCX swap still finds the previous file.
        const oldSnap = await getDoc(doc(db, collectionName, date));
        const oldData = oldSnap.exists() ? oldSnap.data() : null;
        const oldStoragePath = oldData
            ? (oldData.storagePath ?? legacyDocPath(collectionName, date, oldData.fileType))
            : null;

        // Generated HERE (impure) so the path builder stays pure.
        const uploadId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const newStoragePath = versionedDocPath(collectionName, date, uploadId, fileType);
        const storageRef = ref(storage, newStoragePath);

        // AN IN-MEMORY COPY, NEVER THE PICKED FILE. On iOS 26.5 through 27 a picked File sent as a request body from
        // a page a service worker controls arrives with Content-Length: 0 (WebKit bug 319985), and Storage uploads
        // over XHR from exactly such a page.
        const body = new Blob([await file.arrayBuffer()], { type: mimeType });

        /**
         * A `permission-denied` on our record write, read before it is believed (header): from the SERVER, never this
         * device's cache. Nothing is written.
         * @param {any} refusal  the `permission-denied` the write was answered with
         * @returns {Promise<void>} resolves only when the server's record names OUR path; rejects
         *   `upload/unconfirmed` when it cannot be read, and with `refusal` itself otherwise
         */
        const settleRefusal = async (refusal) => {
            /** @type {import('firebase/firestore').DocumentData|null} */
            let live = null;
            let readable = true;
            try {
                const snap = await getDocFromServer(doc(db, collectionName, date));
                live = snap.exists() ? snap.data() : null;
            } catch (readErr) {
                readable = false;
                console.warn(`[upload] ${logTag} write refused, and the record could not be read; cannot confirm:`, /** @type {{ code?: string }|null|undefined} */ (readErr)?.code);
            }
            const livePath = live ? (live.storagePath ?? legacyDocPath(collectionName, date, live.fileType)) : null;
            const verdict = resolveUploadCommit({ ourPath: newStoragePath, oldPath: oldStoragePath, livePath, readable });
            if (verdict === 'committed') {
                console.log(`[upload] ${logTag} the refused write was a re-send of one that had committed — keeping it`);
                return;
            }
            // Our first send may be the live record, so this is never a rollback.
            if (verdict === 'ambiguous') {
                throw Object.assign(new Error('Could not confirm the upload saved.'), { code: 'upload/unconfirmed', cause: refusal });
            }
            throw refusal;   // the outer catch rolls back
        };

        let storageUrl;
        try {
            await uploadBytesWithClaimRetry(uploadBytes, storageRef, body, { contentType: mimeType });
            storageUrl = await getDownloadURL(storageRef);  // never expires
            /** @type {Record<string, any>} */
            const firestoreDoc = {
                date, storageUrl, storagePath: newStoragePath, fileType,
                uploadedAt: serverTimestamp(), uploadedBy, ...extraFields,
            };
            try {
                await guardCommit(setDoc(doc(db, collectionName, date), firestoreDoc).catch(
                    (/** @type {any} */ e) => (e?.code === 'permission-denied' ? settleRefusal(e) : Promise.reject(e))));
            } catch (setErr) {
                const e = /** @type {any} */ (setErr);
                // SIGNED OUT MID-COMMIT: Firestore keeps the write queued for that account and never settles it, so
                // it is UNCONFIRMED — never a failure, never a rollback.
                //
                // It leaves with its OWN code (SIGNED_OUT_CODE), never renamed `upload/unconfirmed`: it is answered
                // by signing in again, not by looking, and the page's write gate counts only this code, so renamed,
                // Operations would stop holding an update (AUTH_AND_SESSIONS 22).
                if (!RETRIABLE_FIRESTORE_CODES.has(e?.code)) throw setErr;
                console.warn(`[upload] ${logTag} setDoc attempt 1 failed (${e?.code}) — checking what committed`);
                await sleep(2000);
                /** @type {import('firebase/firestore').DocumentData|null} */
                let liveNow = null;
                let readable = true;
                try {
                    const snap = await getDoc(doc(db, collectionName, date));
                    liveNow = snap.exists() ? snap.data() : null;
                } catch (readErr) {
                    // We know nothing, which is NOT permission to re-issue: `upload-commit.js` answers `ambiguous`.
                    readable = false;
                    console.warn(`[upload] ${logTag} post-failure read failed; cannot confirm:`, /** @type {{ code?: string }|null|undefined} */ (readErr)?.code);
                }
                const livePath = liveNow
                    ? (liveNow.storagePath ?? legacyDocPath(collectionName, date, liveNow.fileType))
                    : null;
                const verdict = resolveUploadCommit({
                    ourPath: newStoragePath, oldPath: oldStoragePath, livePath, readable,
                });
                if (verdict === 'committed') {
                    console.log(`[upload] ${logTag} first write had committed after all — not re-writing`);
                } else if (verdict === 'superseded') {
                    // Ours is an orphan, and this must NOT report success: the admin would believe staff will open
                    // their file. The outer catch deletes our object; a delete here too would race over one path.
                    const sup = /** @type {Error & { code?: string }} */ (new Error('A newer upload for this date was saved by someone else.'));
                    sup.code = 'upload/superseded';
                    throw sup;
                } else if (verdict === 'ambiguous') {
                    // Report UNCONFIRMED and touch nothing: a re-issue is the original race, and our object may be
                    // the live one.
                    const amb = /** @type {Error & { code?: string }} */ (new Error('Could not confirm the upload saved.'));
                    amb.code = 'upload/unconfirmed';
                    throw amb;
                } else {
                    // verdict === 'retry'. A competing upload can commit between the read and the write, so the retry
                    // is a COMPARE-AND-SET: re-read inside a transaction and write only if the document is still what
                    // the check was made against. The verdict is `resolveUploadCommit`'s again, never a second copy
                    // of its rules.
                    await runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
                        const ref  = doc(db, collectionName, date);
                        const snap = await tx.get(ref);
                        const now  = snap.exists() ? snap.data() : null;
                        const nowPath = now
                            ? (now.storagePath ?? legacyDocPath(collectionName, date, now.fileType))
                            : null;
                        const again = resolveUploadCommit({
                            ourPath: newStoragePath, oldPath: oldStoragePath, livePath: nowPath,
                            readable: true,
                        });
                        if (again === 'committed') return;            // ours landed in the gap
                        if (again === 'superseded') {
                            const sup = /** @type {Error & { code?: string }} */ (new Error('A newer upload for this date was saved by someone else.'));
                            sup.code = 'upload/superseded';
                            throw sup;
                        }
                        tx.set(ref, firestoreDoc);
                    });
                }
            }
        } catch (err) {
            // Roll back ONLY on a definite non-commit. A still-retriable FINAL error is commit-ambiguous: deleting
            // could leave staff a 404, keeping costs at most one orphan. `upload/unconfirmed` and a sign-out count
            // the same. `upload/superseded` does NOT: the read PROVED somebody else's document is live.
            const _code = /** @type {{ code?: string }|null|undefined} */ (err)?.code;
            const _retriable = RETRIABLE_FIRESTORE_CODES.has(_code);
            if (!_retriable && _code !== 'upload/unconfirmed' && _code !== SIGNED_OUT_CODE) {
                deleteObject(storageRef).catch(/** @param {unknown} e */ e => console.warn(`[upload] ${logTag} rollback failed:`, e));
            } else {
                console.warn(`[upload] ${logTag} commit-ambiguous failure — leaving new Storage object in place:`, _code);
            }
            // …and SAYS so: thrown as its raw code the card would read "Upload failed — please try again" about a
            // document that may be live. The original stays on `cause`.
            if (_retriable) {
                throw Object.assign(new Error('Could not confirm the upload saved.'), { code: 'upload/unconfirmed', cause: err });
            }
            throw err;
        }

        if (oldStoragePath && oldStoragePath !== newStoragePath) {
            deleteObject(ref(storage, oldStoragePath)).catch(
                /** @param {unknown} e */ e => console.warn(`[upload] ${logTag} old-file cleanup failed (orphaned):`, e)
            );
        }

        postCommit?.({ storage, ref, deleteObject });
        return storageUrl;
    }

    /**
     * A Circular or Newsletter upload, with the six-month prune after it commits.
     * @param {string} collectionName @param {string} date @param {File} file @param {string} uploadedBy
     * @returns {Promise<string>}
     */
    function uploadDoc(collectionName, date, file, uploadedBy) {
        return transactionalUpload(collectionName, date, file, uploadedBy, {
            logTag: collectionName,
            postCommit: ({ storage, ref, deleteObject }) =>
                pruneOldDocs(collectionName, date, storage, ref, deleteObject,
                    { db, doc, getDoc, collection, query, where, getDocs, runTransaction })
                    .catch(/** @param {unknown} e */ e => console.error(`[pruneOldDocs] ${collectionName}:`, e)),
        });
    }

    /**
     * The latest document in a collection (one-shot); a row with no `storageUrl` is absent. ONLY THE SERVER CAN SAY
     * "NONE": offline `getDocs` resolves from cache (CALENDAR_DATA.md 16), and an EMPTY cache is a read that could
     * not be made, so it is thrown and the drawer and viewer offer a retry. A cached document is returned `fromCache:
     * true` (the latest SEEN, labelled a saved copy).
     * @param {string} collectionName
     * @returns {Promise<any>} the latest document's data with `fromCache`, or null
     */
    async function latestIn(collectionName) {
        const q = query(collection(db, collectionName), orderBy('date', 'desc'), limit(1));
        const snap = await getDocs(q);
        if (snap.empty && snap.metadata?.fromCache) {
            throw Object.assign(new Error('Only this device\'s cache answered, and it holds none.'), { code: CACHE_ONLY_EMPTY });
        }
        if (snap.empty) return null;
        const data = snap.docs[0].data();
        return data.storageUrl ? { ...data, fromCache: !!snap.metadata?.fromCache } : null;
    }

    return {
        /**
         * Upload a Huddle for a date; latest wins. Its three-month retention is pruned server-side by ingestHuddle,
         * so no postCommit.
         * @param {string} date @param {File} file @param {string} uploadedBy
         * @param {string|null} [htmlContent] pre-converted HTML for DOCX; null for PDF
         * @returns {Promise<string>} download URL
         */
        uploadHuddle: (date, file, uploadedBy, htmlContent = null) =>
            transactionalUpload(collections.huddles, date, file, uploadedBy, {
                logTag: 'huddle',
                extraFields: htmlContent !== null ? { htmlContent } : {},
            }),

        /** @param {string} date @param {File} file @param {string} uploadedBy @returns {Promise<string>} */
        uploadCircular: (date, file, uploadedBy) =>
            uploadDoc(collections.circulars, date, file, uploadedBy),

        /** @param {string} date @param {File} file @param {string} uploadedBy @returns {Promise<string>} */
        uploadNewsletter: (date, file, uploadedBy) =>
            uploadDoc(collections.newsletters, date, file, uploadedBy),

        /** @returns {Promise<any>} null or a rejection as `latestIn` */
        getLatestCircular: () => latestIn(collections.circulars),

        /** @returns {Promise<any>} null or a rejection as `latestIn` */
        getLatestNewsletter: () => latestIn(collections.newsletters),

        /**
         * Read ONCE — for Operations' upload receipt and status row and the ☰ menu's one-tap file open; the Calendar
         * keeps its live listener below.
         * @returns {Promise<any>} null or a rejection as `latestIn`
         */
        getLatestHuddle: () => latestIn(collections.huddles),

        /**
         * @param {string} date 'YYYY-MM-DD' @returns {Promise<any>} the Huddle filed under `date` when it holds a
         *   file, else null — read before a hand upload replaces it (huddle.js). Rejects as `getDoc` does.
         */
        getHuddleFiledOn: async (date) => {
            const snap = await getDoc(doc(db, collections.huddles, date));
            const data = snap.exists() ? snap.data() : null;
            return data?.storageUrl ? data : null;
        },

        /**
         * Real-time updates for the latest Huddle: at once from the cache, again when the network confirms, and on
         * each new one.
         * @param {Function} onData the huddle data or null — and, second, whether that answer came from the local
         *   cache only (an empty cache is not "none uploaded")
         * @param {Function} onError
         * @returns {Function} unsubscribe
         */
        subscribeToLatestHuddle: (onData, onError) => {
            const q = query(collection(db, collections.huddles), orderBy('date', 'desc'), limit(1));
            // WITH METADATA CHANGES, so the server CONFIRMING the cached Huddle is an answer too. Without it the SDK
            // raises nothing when the server merely agrees, and the viewer, which holds a waiting tap for the server,
            // could not tell "the cache was right" from "no answer yet" (calendar-huddle-viewer.js).
            return onSnapshot(q, { includeMetadataChanges: true }, /** @param {import('firebase/firestore').QuerySnapshot} snap */ (snap) => {
                const fromCache = !!snap.metadata?.fromCache;
                if (snap.empty) { onData(null, fromCache); return; }
                const data = snap.docs[0].data();
                if (!data.storageUrl) console.warn('[Huddle] Document missing storageUrl:', snap.docs[0].id);
                onData(data.storageUrl ? data : null, fromCache);
            }, onError);
        },
    };
}

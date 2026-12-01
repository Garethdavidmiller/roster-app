// @ts-check
/**
 * documents-client.js — the browser's side of the three date-keyed document collections (Daily Huddle ·
 * Weekly Retail Circular · Marylebone Newsletter).
 *
 * **A live document must never point at a file that is not there.** An upload writes to Storage and Firestore
 * with no transaction across them, so:
 * · the file is signature-checked BEFORE anything is written (no renamed non-PDF behind a trusted link);
 * · the new object goes to a VERSIONED path, so the old file stays readable until Firestore commits (a
 * PDF↔DOCX swap cannot orphan it);
 * · a failed `setDoc` rolls the new object back ONLY when the failure is definite — a retriable final error
 * is commit-AMBIGUOUS, and deleting there leaves a committed document pointing at nothing (an orphaned file
 * is recoverable, a 404 behind the Huddle button is not);
 * · a retriable failure RESOLVES BY READING, never a blind re-issue (`resolveUploadCommit`):
 * `deadline-exceeded` can follow a commit, and a blind retry can overwrite a competing upload's reference
 * with a path it already deleted;
 * · when that READ fails we write NOTHING: reported unconfirmed, both systems left exactly as they are.
 *
 * ── THE SDK'S OWN RE-SEND: REFUSED BY THE RULES, AND READ BACK HERE ── The first `setDoc` can be re-sent by
 * the SDK on reconnecting, hours later; if Operations → Document links moved the record to a new key
 * meanwhile, the re-send put the old link back. (A transaction would recognise its own write but cannot wait
 * offline.) Two halves, neither enough alone:
 * · firestore.rules refuses a browser write that keeps `storagePath` and changes `storageUrl`
 * (`linkChangesOnlyWithFile`);
 * · that refusal reaches THIS `setDoc` as `permission-denied` although it committed, so a refusal is read
 * back from the SERVER first (`settleRefusal`, `getDocFromServer`) and judged by `resolveUploadCommit`: our
 * path live → success, superseded file swept; read fails → `upload/unconfirmed`, nothing undone; otherwise
 * the refusal stands and the new file is rolled back. Nothing is written again after a refusal.
 * Not reached: a re-send after ANOTHER upload replaced the record (indistinguishable from a deliberate
 * re-upload). Document links → Check counts such a record, and re-uploading that date mends it.
 *
 * A FACTORY, NOT A MODULE THAT IMPORTS `db`: (1) firebase-client.js re-exports these, so importing back would
 * be a cycle (`import-graph.test.mjs`); (2) with every handle INJECTED it **loads in Node**, so a fake
 * `setDoc` throwing `deadline-exceeded` can test the ordering — the highest-risk, least reachable code here.
 * The ambiguous-commit decision is `upload-commit.js`, the sweep `doc-retention.js`; this owns the sequence.
 */

import { SIGNED_OUT_CODE } from './claim-retry.js';

/**
 * Firestore error codes that warrant a single retry — transient service unavailability only.
 * @type {Set<string|undefined>}  asked with an error's code, which may be missing
 */
const RETRIABLE_FIRESTORE_CODES = new Set(['unavailable', 'deadline-exceeded', 'internal']);

/** What `latestIn` throws when only this device's cache answered, empty — see `latestIn`. */
const CACHE_ONLY_EMPTY = 'documents/cache-only-empty';

/**
 * Check a file's leading bytes match its declared type before upload (PDF `%PDF-`, DOCX `PK\x03\x04`) —
 * mirroring the server's `fileSignatureMatches` (`functions/roster-parse-helpers.js`). **Fails CLOSED**:
 * unreadable or under 5 bytes cannot be genuine. Admin-only manual path, so a rejection is retryable.
 * @param {File}         file         the chosen file
 * @param {'pdf'|'docx'} expectedType the type derived from the filename
 * @returns {Promise<void>} resolves when valid; throws `Error('SIGNATURE_MISMATCH')` when invalid/unreadable
 */
export async function assertFileSignature(file, expectedType) {
    let bytes;
    try {
        bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    } catch {
        throw new Error('SIGNATURE_MISMATCH'); // can't read the file — fail CLOSED (admin-only, retryable)
    }
    if (bytes.length < 5) throw new Error('SIGNATURE_MISMATCH'); // too short to be a real PDF/DOCX — fail closed
    // %PDF-  → 25 50 44 46 2D
    const isPdfSig = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 &&
                     bytes[3] === 0x46 && bytes[4] === 0x2D;
    // PK\x03\x04 → 50 4B 03 04 (ZIP container; DOCX is a ZIP)
    const isZipSig = bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04;
    if (expectedType === 'pdf'  && !isPdfSig) throw new Error('SIGNATURE_MISMATCH');
    if (expectedType === 'docx' && !isZipSig) throw new Error('SIGNATURE_MISMATCH');
}


/**
 * The Storage SDK handles the upload sequence uses, from the lazily imported module.
 * @typedef {{
 *   storage: import('firebase/storage').FirebaseStorage,
 *   ref: typeof import('firebase/storage').ref,
 *   uploadBytes: typeof import('firebase/storage').uploadBytes,
 *   getDownloadURL: typeof import('firebase/storage').getDownloadURL,
 *   deleteObject: typeof import('firebase/storage').deleteObject,
 * }} StorageSdk
 */

/**
 * Build the document-collection client. Every Firebase handle arrives here, so the whole upload sequence
 * replays in Node against fakes.
 * @param {object} deps
 * @param {import('firebase/firestore').Firestore} deps.db  the Firestore instance
 * @param {Record<string,string>} deps.collections   COLLECTIONS (huddles/circulars/newsletters)
 * @param {any} deps.fs                        the Firestore functions this module calls: doc, getDoc,
 *                                             getDocFromServer, setDoc, collection, query, where,
 *                                             orderBy, limit, getDocs, onSnapshot, runTransaction,
 *                                             serverTimestamp
 * @param {() => Promise<StorageSdk>} deps.getStorageSdk    resolves { storage, ref, uploadBytes, getDownloadURL, deleteObject }
 * @param {(uploadBytes:any, ref:any, file:any, meta:any) => Promise<any>} deps.uploadBytesWithClaimRetry
 * @param {object} deps.utils                  the pure path/type helpers
 * @param {(f:any)=>boolean} deps.utils.isDocxUpload
 * @param {(t:'pdf'|'docx')=>string} deps.utils.uploadMimeType
 * @param {(c:string,d:string,t?:string)=>string} deps.utils.legacyDocPath
 * @param {(c:string,d:string,id:string,t:string)=>string} deps.utils.versionedDocPath
 * @param {(a:any)=>string} deps.resolveUploadCommit  the pure ambiguous-commit verdict
 * @param {(...a:any[])=>Promise<any>} deps.pruneOldDocs  the six-month sweep
 * @param {(p: Promise<any>) => Promise<any>} [deps.guardCommit]  stop waiting on a commit whose account has gone
 * @param {(ms:number)=>Promise<void>} [deps.sleep]   the pause before re-reading after an ambiguous
 *                                             write. Real time in production; a test passes an instant
 *                                             one so each ambiguous-commit case does not cost 2 s.
 * @returns {{
 *   uploadHuddle: (date:string, file:any, uploadedBy:string, htmlContent?:string|null) => Promise<string>,
 *   uploadCircular: (date:string, file:any, uploadedBy:string) => Promise<string>,
 *   uploadNewsletter: (date:string, file:any, uploadedBy:string) => Promise<string>,
 *   getLatestCircular: () => Promise<any>,
 *   getLatestNewsletter: () => Promise<any>,
 *   getLatestHuddle: () => Promise<any>,
 *   subscribeToLatestHuddle: (onData:Function, onError:Function) => Function,
 * }}
 */
export function buildDocumentClient({
    db, collections, fs, getStorageSdk, uploadBytesWithClaimRetry,
    utils, resolveUploadCommit, pruneOldDocs,
    sleep = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms)),
    // Stops waiting on a commit whose account has gone (claim-retry.js abandonOnSignOut). Identity
    // by default so the replay tests need nothing; firebase-client.js passes the real one.
    guardCommit = (/** @type {Promise<any>} */ p) => p,
}) {
    const {
        doc, getDoc, getDocFromServer, setDoc, collection, query, where, orderBy, limit,
        getDocs, onSnapshot, runTransaction, serverTimestamp,
    } = fs;
    const { isDocxUpload, uploadMimeType, legacyDocPath, versionedDocPath } = utils;

    /**
     * The shared transactional upload engine behind all three collections. Flow: read the old
     * storagePath → write a VERSIONED Storage object → getDownloadURL → setDoc (resolve-by-reading
     * on a retriable code, and on a refusal) → roll the new object back only on a DEFINITE
     * non-commit → best-effort delete of the superseded old object after commit. The reasoning for
     * each step is in the module header; do not reorder them.
     *
     * @param {string} collectionName  Firestore collection AND Storage folder prefix (e.g. 'huddles')
     * @param {string} date            ISO "YYYY-MM-DD" (also the Firestore doc id)
     * @param {File}   file            PDF or Word (.docx)
     * @param {string} uploadedBy      memberName of the uploading admin
     * @param {{ extraFields?: Record<string, any>, postCommit?: (sdk: any) => void, logTag?: string }} [opts]
     * @returns {Promise<string>} the permanent tokenised download URL of the stored file
     */
    async function transactionalUpload(collectionName, date, file, uploadedBy, opts = {}) {
        const { extraFields = {}, postCommit, logTag = collectionName } = opts;
        // Detect by extension OR the docx MIME so it matches the accept predicate (isDocxFile) — a
        // .docx accepted via its MIME (a cloud/Android picker with no .docx in the name) would
        // otherwise be mis-detected as 'pdf' and rejected with a confusing "not a valid" error.
        const fileType = isDocxUpload(file) ? 'docx' : 'pdf';
        await assertFileSignature(file, fileType);   // reject a renamed/mismatched file before Storage
        // Set the MIME explicitly — Android sometimes reports a .docx (a ZIP archive) as
        // application/zip or application/octet-stream, which can trip the Storage content-type rule.
        const mimeType = uploadMimeType(fileType);
        const { storage, ref, uploadBytes, getDownloadURL, deleteObject } = await getStorageSdk();

        // Read the previous storagePath first (storagePath added v13.99 — legacyDocPath is the
        // fallback for older docs, honouring the OLD doc's fileType so a PDF↔DOCX swap still finds
        // and cleans up the previous file).
        const oldSnap = await getDoc(doc(db, collectionName, date));
        const oldData = oldSnap.exists() ? oldSnap.data() : null;
        const oldStoragePath = oldData
            ? (oldData.storagePath ?? legacyDocPath(collectionName, date, oldData.fileType))
            : null;

        // The upload id is generated HERE (impure) so the path builder stays pure.
        const uploadId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const newStoragePath = versionedDocPath(collectionName, date, uploadId, fileType);
        const storageRef = ref(storage, newStoragePath);

        // AN IN-MEMORY COPY, NEVER THE PICKED FILE (v24.61, iOS audit). On iOS 26.5 through 27 a File
        // from a file picker, sent as a request body from a page a service worker controls, arrives
        // with Content-Length: 0 (WebKit bug 319985, confirmed on iOS 27; fix not in any release) — and
        // Storage uploads over XHR from exactly such a page. Reading the bytes first sidesteps it; the
        // roster PDF was never exposed because it travels as base64 JSON. The signature check above has
        // already proved the first bytes readable, so a read that fails here is a genuinely unreadable
        // file and surfaces as the upload failing, as it should.
        const body = new Blob([await file.arrayBuffer()], { type: mimeType });

        /**
         * A `permission-denied` on our record write, read before it is believed: it may be the SDK
         * re-sending our own committed write, refused because Document links has since moved the
         * record's link (the header). The record is read from the SERVER, never this device's cache,
         * and judged by the same `resolveUploadCommit` as an ambiguous answer. Nothing is written.
         * @param {any} refusal  the `permission-denied` the write was answered with
         * @returns {Promise<void>} resolves only when the server's record names OUR path — our commit;
         *   rejects `upload/unconfirmed` when it cannot be read, and with `refusal` itself otherwise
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
            // Unreadable: our first send may be the live record, so this is never a rollback.
            if (verdict === 'ambiguous') {
                throw Object.assign(new Error('Could not confirm the upload saved.'), { code: 'upload/unconfirmed', cause: refusal });
            }
            throw refusal;   // the record is not ours: the refusal stands, and the outer catch rolls back
        };

        let storageUrl;
        try {
            await uploadBytesWithClaimRetry(uploadBytes, storageRef, body, { contentType: mimeType });
            storageUrl = await getDownloadURL(storageRef);  // permanent tokenised URL — never expires
            /** @type {Record<string, any>} */
            const firestoreDoc = {
                date, storageUrl, storagePath: newStoragePath, fileType,
                uploadedAt: serverTimestamp(), uploadedBy, ...extraFields,
            };
            try {
                // A refusal is settled by reading before anything below sees it (`settleRefusal`):
                // it may be our own committed write, re-sent by the SDK.
                await guardCommit(setDoc(doc(db, collectionName, date), firestoreDoc).catch(
                    (/** @type {any} */ e) => (e?.code === 'permission-denied' ? settleRefusal(e) : Promise.reject(e))));
            } catch (setErr) {
                const e = /** @type {any} */ (setErr);
                // SIGNED OUT MID-COMMIT. Firestore keeps the write queued for that account
                // and never settles it, so this used to sit on "Uploading…" for good. It may still
                // land, so it is UNCONFIRMED — never a failure, and never a rollback of our object,
                // which the live document may yet point at: the outer catch keeps the file.
                //
                // It leaves through the rethrow below with its OWN code (SIGNED_OUT_CODE), and is
                // never renamed `upload/unconfirmed` again (whole-app review, 10 Nov 2026). The two
                // are different causes with different instructions: a sign-out is answered by signing
                // in again (`unconfirmedWriteLine`, claim-retry.js), a failed read by looking. Renamed,
                // it was worded "the connection dropped mid-save", and the page's write gate — which
                // counts only this code — never heard of it, so Operations stopped holding an update
                // the moment the button came back (AUTH_AND_SESSIONS 22).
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
                    // Could not read either, so we know nothing. That is NOT permission to re-issue
                    // — see `upload-commit.js`, which turns it into `ambiguous` rather than `retry`.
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
                    // Somebody else's upload is live. Ours is an orphan, and this must NOT report
                    // success — that would send the admin away believing their file is the one staff
                    // will open. The throw goes to the outer catch, whose non-retriable branch
                    // deletes our object: the rollback belongs there, and duplicating it here would
                    // mean two deletes racing over one path for no gain.
                    const sup = /** @type {Error & { code?: string }} */ (new Error('A newer upload for this date was saved by someone else.'));
                    sup.code = 'upload/superseded';
                    throw sup;
                } else if (verdict === 'ambiguous') {
                    // We could not read, so we cannot say whether our write landed — and a blind
                    // re-issue here is the original race with a failed read standing in for the
                    // ambiguity. Report it as UNCONFIRMED and touch nothing: no second write, and
                    // (see the outer catch) no rollback either, because our object may be the one
                    // the live document points at.
                    const amb = /** @type {Error & { code?: string }} */ (new Error('Could not confirm the upload saved.'));
                    amb.code = 'upload/unconfirmed';
                    throw amb;
                } else {
                    // verdict === 'retry': the read said nothing of ours committed, so re-issuing is
                    // right — but the read and the write are two calls, and a competing upload can
                    // commit between them. That window is the same TOCTOU the read was added to
                    // close, moved one step later, and a blind `setDoc` here would overwrite their
                    // file reference with a path they have already deleted (v22.19, external review).
                    //
                    // So the retry is a COMPARE-AND-SET: re-read inside a transaction and write only
                    // if the document is still what the check was made against. The verdict comes
                    // from the same `resolveUploadCommit`, not a restatement of it — a second copy
                    // of these rules is how the first one drifted.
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
            // Old file is unaffected. Roll back the new object ONLY on a non-retriable failure
            // (definite non-commit). A still-retriable FINAL error is commit-ambiguous — deleting
            // could leave a committed doc pointing at nothing (staff taps 404 until re-upload) — so
            // leave the file (at most one orphan, which the next upload's cleanup tolerates).
            // `upload/unconfirmed` and a sign-out join the retriable codes here for the same reason
            // they are listed: our write MAY have committed, so deleting the object could leave a
            // live document pointing at nothing. `upload/superseded` deliberately does NOT — there
            // the read PROVED somebody else's document is live, so ours is an orphan with a known name.
            const _code = /** @type {{ code?: string }|null|undefined} */ (err)?.code;
            const _retriable = RETRIABLE_FIRESTORE_CODES.has(_code);
            if (!_retriable && _code !== 'upload/unconfirmed' && _code !== SIGNED_OUT_CODE) {
                deleteObject(storageRef).catch(/** @param {unknown} e */ e => console.warn(`[upload] ${logTag} rollback failed:`, e));
            } else {
                console.warn(`[upload] ${logTag} commit-ambiguous failure — leaving new Storage object in place:`, _code);
            }
            // …and SAYS so (whole-app review, 10 Nov 2026). A still-retriable final error — the
            // compare-and-set retry ending `unavailable` after the first write ended
            // `deadline-exceeded` — is exactly the state `upload/unconfirmed` names, and the line
            // above has just judged it so by keeping the file. Thrown as its raw code, the card
            // read it as a plain failure ("Upload failed — please try again") about a document
            // that may be live. The original stays on `cause`.
            if (_retriable) {
                throw Object.assign(new Error('Could not confirm the upload saved.'), { code: 'upload/unconfirmed', cause: err });
            }
            throw err;
        }

        // Firestore committed: asynchronously remove the superseded old object (best-effort).
        if (oldStoragePath && oldStoragePath !== newStoragePath) {
            deleteObject(ref(storage, oldStoragePath)).catch(
                /** @param {unknown} e */ e => console.warn(`[upload] ${logTag} old-file cleanup failed (orphaned):`, e)
            );
        }

        postCommit?.({ storage, ref, deleteObject });
        return storageUrl;
    }

    /**
     * Circular/newsletter uploads: download-only (no inline conversion, so no extraFields), with
     * the six-month prune running post-commit.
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
     * The latest document in a date-keyed collection (one-shot); a row with no `storageUrl` is absent.
     * ONLY THE SERVER CAN SAY "NONE" (10 Nov 2026), as the Huddle listener's rule: offline `getDocs` resolves
     * from cache (CALENDAR_DATA.md 16), and an EMPTY cache is a read that could not be made — thrown, so the
     * drawer and viewer say they could not connect, with a retry. A cached document is returned `fromCache:
     * true` (the latest SEEN, labelled a saved copy); a server answer `fromCache: false`.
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
         * Upload a Huddle file (PDF or Word .docx) for a given date. Overwrites any existing upload
         * for that date (latest wins). The `fileType` field tells the app whether to open the file
         * directly (PDF) or via the Office Online viewer (docx). Three-month huddle retention is
         * pruned server-side by the ingestHuddle Cloud Function, so there is no postCommit here.
         * @param {string} date @param {File} file @param {string} uploadedBy
         * @param {string|null} [htmlContent] pre-converted HTML for DOCX; null for PDF
         * @returns {Promise<string>} download URL of the stored file
         */
        uploadHuddle: (date, file, uploadedBy, htmlContent = null) =>
            transactionalUpload(collections.huddles, date, file, uploadedBy, {
                logTag: 'huddle',
                extraFields: htmlContent !== null ? { htmlContent } : {},
            }),

        /**
         * Upload a Weekly Retail Circular (PDF or Word .docx). Documents older than six months are
         * pruned after each upload.
         * @param {string} date @param {File} file @param {string} uploadedBy @returns {Promise<string>}
         */
        uploadCircular: (date, file, uploadedBy) =>
            uploadDoc(collections.circulars, date, file, uploadedBy),

        /**
         * Upload a Marylebone Newsletter (PDF or Word .docx). Same six-month prune.
         * @param {string} date @param {File} file @param {string} uploadedBy @returns {Promise<string>}
         */
        uploadNewsletter: (date, file, uploadedBy) =>
            uploadDoc(collections.newsletters, date, file, uploadedBy),

        /** @returns {Promise<any>} the latest Retail Circular, or null if the server says none is
         *  uploaded; rejects when only an empty cache answered (`latestIn`) */
        getLatestCircular: () => latestIn(collections.circulars),

        /** @returns {Promise<any>} the latest Newsletter, or null if the server says none is uploaded;
         *  rejects when only an empty cache answered (`latestIn`) */
        getLatestNewsletter: () => latestIn(collections.newsletters),

        /** @returns {Promise<any>} the latest Huddle, read ONCE — for Operations' upload receipt, which
         *  asks whether a newer one hides the one just filed (doc-upload.js). The Calendar keeps its live
         *  listener below; this does not replace it. Null, or a rejection, as `latestIn`. */
        getLatestHuddle: () => latestIn(collections.huddles),

        /**
         * Subscribe to real-time updates for the latest Huddle document. Fires immediately with
         * cached data (IndexedDB) on repeat visits, then again when the network confirms — so the
         * Huddle button becomes active almost instantly — and again whenever a new huddle arrives.
         * @param {Function} onData  called with the huddle data object, or null — and, second, whether
         *   that answer came from the local cache only (an empty cache is not "none uploaded")
         * @param {Function} onError called with the Firestore error if the listener fails
         * @returns {Function} unsubscribe
         */
        subscribeToLatestHuddle: (onData, onError) => {
            // Single-field orderBy — Firestore auto-indexes this; no composite index needed.
            const q = query(collection(db, collections.huddles), orderBy('date', 'desc'), limit(1));
            // WITH METADATA CHANGES, so the server CONFIRMING the cached Huddle is an answer
            // too. Without it the SDK raises nothing when the server merely agrees with the cache
            // (QueryListener.shouldRaiseEvent withholds a sync-state change alone), and the viewer — which
            // holds a waiting tap for the server rather than open yesterday's Huddle as the latest — could
            // not tell "the cache was right" from "the server has not answered" (calendar-huddle-viewer.js).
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

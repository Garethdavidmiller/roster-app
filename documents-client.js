// @ts-check
/**
 * documents-client.js — the browser's side of the three date-keyed document collections
 * (Daily Huddle · Weekly Retail Circular · Marylebone Newsletter).
 *
 * ── THE ONE INVARIANT ───────────────────────────────────────────────────────────────────────────
 *
 * **A live document must never point at a file that is not there.** An upload writes to TWO
 * systems — the bytes go to Storage, the metadata to Firestore — and there is no transaction
 * across them. Every rule in this module exists to keep those two in step across a failure:
 *
 * · the file is signature-checked BEFORE anything is written, so a renamed non-PDF never reaches
 *   Storage behind a trusted in-app link;
 * · the new object goes to a VERSIONED path, so the old file stays readable until Firestore
 *   commits — a re-upload (including a PDF↔DOCX swap, which changes the extension) cannot orphan
 *   the document mid-commit;
 * · a failed `setDoc` rolls the new object back ONLY when the failure is definite. A still-retriable
 *   final error is commit-AMBIGUOUS, and deleting there would leave a committed document pointing
 *   at nothing — one orphaned file is recoverable, a 404 behind the staff Huddle button is not. Nor
 *   is a refusal definite until the server's record says it is not ours (the re-send, below);
 * · a retriable failure RESOLVES BY READING rather than re-issuing blind (`resolveUploadCommit`),
 *   because a `deadline-exceeded` can be raised after the server committed, and a blind retry can
 *   overwrite a competing upload's file reference with a path that upload has already deleted;
 * · and when that READ itself fails we write NOTHING. The upload is reported unconfirmed
 *   and both systems are left exactly as they are — no second `setDoc`, no rollback — because an
 *   unreadable Firestore tells us neither whether we committed nor whether somebody superseded us.
 *
 * Those five are one argument, and they were previously spread through the middle of
 * `firebase-client.js` between the auth bootstrap, the push-subscription writers, the password
 * timestamps, the analytics counters and the error log — five domains that have nothing to do with
 * each other and no reason to be read together.
 *
 * ── THE SDK'S OWN RE-SEND: REFUSED BY THE RULES, AND READ BACK HERE ───────────────
 *
 * The retry below re-reads first and writes nothing when the record already names our path — the
 * same guard ingestHuddle's re-run has. But the FIRST `setDoc` is sent at least once: when the
 * connection drops after the server committed and before its acknowledgement arrived, the SDK sends
 * the same write again on reconnecting, which may be hours later. If Operations → Document links moved
 * the record onto a new key in between, the re-send put our first link back, and once that run had
 * taken the old key away the stored link opened nothing. A transaction would recognise its own write,
 * but it cannot wait offline as a `setDoc` does: in a weak signal it would turn an upload that saves
 * on reconnecting into one reported as unconfirmed. So the guard is in two halves, and neither is
 * enough alone:
 *
 * · firestore.rules refuses a browser write that keeps a record's `storagePath` and changes its
 *   `storageUrl` (`linkChangesOnlyWithFile`). A real upload names a new path, and an identical
 *   re-send with no run between changes no link, so neither is refused.
 * · That refusal arrives on THIS upload's `setDoc` as `permission-denied`, although its first send
 *   committed. Taken as a definite non-commit, the rollback below would delete the very file the live
 *   record names. So a refusal is read back before it is believed (`settleRefusal`), from the SERVER
 *   (`getDocFromServer`: this device's cache can still hold the record as it was before the upload),
 *   and `resolveUploadCommit` judges what the read found: our path live is our commit, and the upload
 *   ends as a success, the superseded file swept; a read that fails is `upload/unconfirmed`, and
 *   nothing is undone; any other answer leaves the refusal standing, and the new file is rolled back
 *   as before. Nothing is written again after a refusal.
 *
 * What neither half reaches: a re-send that arrives after ANOTHER upload has replaced the record names
 * a different path, which no rule can tell from a deliberate re-upload, so it puts back a file that
 * upload has already deleted. It needs a second upload for the same date — another admin's, or the
 * automatic Huddle — to land between our first send and its re-send; Document links → Check counts
 * such a record among those whose file is gone, and uploading that date again mends it.
 *
 * ── WHY IT IS A FACTORY, AND NOT A MODULE THAT IMPORTS `db` ─────────────────────────────────────
 *
 * Two reasons, and the second is the one that earns it:
 *
 * 1. `firebase-client.js` re-exports these functions, so a module importing `db` back from it would
 *    be a cycle — `import-graph.test.mjs` refuses that, and rightly.
 * 2. With every Firebase handle INJECTED, this file imports nothing from the gstatic CDN and so
 *    **loads in Node**. That is what `doc-retention.js` gained at v21.86 and what this module was
 *    missing: the ordering rules above are the highest-risk code in the upload path and the least
 *    reachable — you cannot force a Firestore failure between two real calls, but you can hand a
 *    fake `setDoc` that throws `deadline-exceeded` and assert what happened to the file.
 *
 * The pure DECISION behind the ambiguous commit already lives, tested, in `upload-commit.js`; the
 * six-month sweep in `doc-retention.js`. This module ORCHESTRATES them — it owns the sequence, not
 * the rules.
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
 * Verify a chosen file's leading bytes (magic number) actually match its declared type before it is
 * uploaded. Browser uploads otherwise trust only the file extension / reported MIME, so a renamed
 * non-PDF (e.g. a `.txt` saved as `.pdf`) would be stored behind a trusted in-app document link.
 * This mirrors the server-side `fileSignatureMatches` check the Cloud Function ingest path already
 * performs (`functions/roster-parse-helpers.js`) — PDF must start with `%PDF-`, DOCX (a ZIP
 * container) with `PK\x03\x04`.
 *
 * **Fails CLOSED**: a file that can't be read, or is shorter than the 5-byte signature
 * window, can't be a genuine PDF/DOCX — a real one is always ≥5 bytes and reads fine — so reject it
 * rather than wave it through. This is an admin-only manual-upload path, so a rejection is
 * retryable (it never affects the server-side daily Huddle ingest, which runs its own check).
 *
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
 * Build the document-collection client.
 *
 * Every Firebase handle arrives here — nothing is imported from the SDK — which is what lets the
 * whole upload sequence be replayed in Node against fakes.
 *
 * @param {object} deps
 * @param {import('firebase/firestore').Firestore} deps.db  the Firestore instance
 * @param {Record<string,string>} deps.collections   COLLECTIONS (huddles/circulars/newsletters)
 * @param {any} deps.fs                        the Firestore functions this module calls: doc, getDoc,
 *                                             getDocFromServer, setDoc, collection, query, where,
 *                                             orderBy, limit, getDocs, onSnapshot, runTransaction,
 *                                             serverTimestamp
 * @param {() => Promise<any>} deps.getStorageSdk    resolves { storage, ref, uploadBytes, getDownloadURL, deleteObject }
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
     * Read the most recent document in a date-keyed collection (one-shot).
     * A row with no `storageUrl` is treated as absent — it points at nothing.
     *
     * ONLY THE SERVER CAN SAY "NONE" (whole-app review, 10 Nov 2026) — the Huddle listener's rule
     * (`subscribeToLatestHuddle` below, and its viewer), which these one-shot reads never got. Offline,
     * `getDocs` resolves from this device's cache (CALENDAR_DATA.md 16), and an EMPTY cache is a read
     * that could not be made, not a document that does not exist. It is thrown, so both callers — the
     * drawer and the in-app viewer — say they could not connect, with a way to try again, instead of
     * "No … has been uploaded yet".
     *
     * A document the cache DOES hold is returned, marked `fromCache: true` (v26.60 review, D-L1): it is
     * the latest this device has SEEN, which may not be the latest there is, so the in-app viewer labels
     * it a saved copy, as the Huddle viewer does. A server answer is marked `fromCache: false`.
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

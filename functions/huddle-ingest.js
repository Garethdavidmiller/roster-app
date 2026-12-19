/**
 * functions/huddle-ingest.js — ingestHuddle, the Daily Huddle upload from Power Automate, server to
 * server (bearer HUDDLE_SECRET). ./documents.js builds it and returns it with the rest of the
 * document domain; index.js re-exports it under the same name.
 *
 * A factory for documents.js's reasons (its header): the shared infrastructure arrives as arguments,
 * and so do `isLatestOfKind` and `sendHuddlePushNotifications`, which stay in documents.js beside
 * HUDDLE_PUSH_PAUSED — one send, one switch, whichever door the Huddle came in by. The 3-month prune
 * and what it may delete: ./huddle-retention.js.
 */

const { onRequest } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const crypto = require('crypto');
const { parseStrictIsoDate, fileSignatureMatches } = require('./roster-parse-helpers');
const { pruneOldHuddles } = require('./huddle-retention');
const { headerText } = require('./request-helpers');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');

/**
 * Build the ingestHuddle endpoint. Called once, from buildDocumentEndpoints.
 * @param {object} deps
 * @param {import('firebase-functions/params').SecretParam} deps.HUDDLE_SECRET
 * @param {import('firebase-functions/params').SecretParam} deps.VAPID_PRIVATE_KEY
 * @param {(req: any, res: any, logTag: string) => Promise<string|null>} deps.readRawBody
 *        shared streaming body reader (also used by parseRosterPDF); null once it has answered
 * @param {() => { year: number, month: number, day: number }} deps.nowInLondon
 *        TZ-independent London calendar date (a 0-based month, as `Date` takes it)
 * @param {(err: unknown) => boolean} deps.isRetriableFirestoreError  commit-ambiguous classifier
 * @param {number}   deps.MAX_FILE_BYTES
 * @param {number}   deps.MAX_HUDDLE_HTML_CHARS
 * @param {(collectionName: string, date: string) => Promise<boolean>} deps.isLatestOfKind
 * @param {(huddleDate: string, vapidPrivate: any) => Promise<void>} deps.sendHuddlePushNotifications
 */
function buildIngestHuddle({
    HUDDLE_SECRET, VAPID_PRIVATE_KEY, readRawBody, nowInLondon, isRetriableFirestoreError,
    MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS, isLatestOfKind, sendHuddlePushNotifications,
}) {

    // The largest .docx the ingest converts to HTML (functions-core-3). Generous on purpose: an
    // ordinary text Huddle is tens of kilobytes, and a file this size whose HTML still fitted
    // MAX_HUDDLE_HTML_CHARS would have to be almost entirely content Word does not render.
    const MAX_DOCX_CONVERT_BYTES = 2 * 1024 * 1024;

    /** London's tomorrow as YYYY-MM-DD — the latest date a Huddle may be filed under, as on the card. */
    function londonTomorrowIso() {
        const { year, month, day } = nowInLondon();
        return new Date(Date.UTC(year, month, day + 1)).toISOString().slice(0, 10);
    }

/**
 * POST /ingestHuddle
 *
 * Called by Power Automate when a Huddle email arrives.
 *
 * Request headers:
 *   Authorization:    Bearer <HUDDLE_SECRET>
 *   Content-Type:     text/plain
 *   X-Huddle-Date:    YYYY-MM-DD   (London date of the huddle)
 *   X-Huddle-Filename: huddle.pdf  (original filename — detects pdf vs docx)
 *
 * Request body:
 *   The raw base64-encoded file content as plain text.
 *   (Power Automate's contentBytes, sent directly — no JSON wrapper.)
 *
 * Success response (200):
 *   { "success": true, "date": "2026-03-19", "storageUrl": "https://..." }
 */
const ingestHuddle = onRequest(
    {
        secrets:       [HUDDLE_SECRET, VAPID_PRIVATE_KEY],
        region:        REGION,
        cors:          false,
        timeoutSeconds: 60,
        // Declared, not the platform's 256 MiB (functions-core-3): a file at the upload cap is held as
        // the base64 body, its text and the decoded bytes at once — measured near 270 MiB just under
        // the cap, before the Storage and Firestore clients. parseRosterPDF has the same cap and 512 MiB.
        memory:        '512MiB',
    },
    async (req, res) => {

        // ---- Method check ----
        if (req.method !== 'POST') {
            res.status(405).json({ error: 'Method not allowed' });
            return;
        }

        // ---- Authentication ----
        // A BLANK OR MALFORMED SECRET IS A DEPLOYMENT FAULT, answered 503 before any compare. Unchecked,
        // an empty secret made the expected header the bare "Bearer ", which a caller sending exactly
        // that would match: the staff-wide Huddle broadcast open to anybody with the URL. Trimmed,
        // because a newline picked up when the secret was piped in can never arrive in a header, so it
        // could only ever refuse the real caller; nor can a control character left inside it.
        const secret = String(HUDDLE_SECRET.value() || '').trim();
        if (!secret || [...secret].some(c => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) {
            console.error(`[ingestHuddle] HUDDLE_SECRET is ${secret ? 'malformed' : 'not configured'}`);
            res.status(503).json({ error: 'Huddle ingest is not configured' });
            return;
        }
        const authHeader = req.headers['authorization'] || '';
        const expected   = `Bearer ${secret}`;
        // Compare byte-length buffers, not string character lengths — a multi-byte
        // UTF-8 char can match character count but differ in byte count, causing
        // timingSafeEqual to throw ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH.
        const authBuf   = Buffer.from(authHeader);
        const expectBuf = Buffer.from(expected);
        const match = authBuf.length === expectBuf.length &&
            crypto.timingSafeEqual(authBuf, expectBuf);
        if (!match) {
            res.status(401).json({ error: 'Unauthorised' });
            return;
        }

        // ---- Metadata from headers ----
        const date     = headerText(req, 'x-huddle-date').trim();
        const filename = headerText(req, 'x-huddle-filename').trim();

        if (!date || !filename) {
            res.status(400).json({ error: 'Missing required headers: x-huddle-date, x-huddle-filename' });
            return;
        }

        const parsedDate = parseStrictIsoDate(date);
        if (!parsedDate) {
            res.status(400).json({ error: 'Invalid date — expected a real YYYY-MM-DD calendar date' });
            return;
        }
        // No later than London's tomorrow, the bound the manual card holds. The flow dates a Huddle
        // by the day its email was received, so this never refuses a real one — but a far-future
        // date would be "the latest" for every Huddle after it: shown in their place, and silencing
        // every notice (isLatestOfKind) until somebody deleted it.
        if (date > londonTomorrowIso()) {
            res.status(400).json({ error: 'Date is in the future — a Huddle is filed under the day it was received' });
            return;
        }

        // ---- Read raw body ----
        // The file arrives as a base64 plain-text body (bypasses the JSON body-size limit);
        // readRawBody size-caps it — a length check on the already-buffered body (request-helpers.js says why).
        let base64Content = await readRawBody(req, res, 'ingestHuddle');
        if (base64Content === null) return;   // helper already sent the 413/400 response

        console.log(`[ingestHuddle] base64 length received: ${base64Content.length}`);

        // Strip internal whitespace — Power Automate may wrap base64 at 76 chars.
        base64Content = base64Content.replace(/\s+/g, '');

        if (!base64Content) {
            res.status(400).json({ error: 'Request body is empty' });
            return;
        }

        // Validate base64 before decode — Node's Buffer.from silently ignores invalid
        // characters rather than throwing, so the try/catch below is not sufficient alone.
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64Content)) {
            res.status(400).json({ error: 'Body must be valid base64' });
            return;
        }

        // ---- Decode file ----
        const fileBuffer = Buffer.from(base64Content, 'base64');

        if (fileBuffer.length === 0) {
            res.status(400).json({ error: 'Decoded file is empty' });
            return;
        }

        if (fileBuffer.length > MAX_FILE_BYTES) {
            res.status(413).json({ error: `File exceeds ${MAX_FILE_BYTES / (1024 * 1024)} MB limit` });
            return;
        }

        // ---- Determine file type ----
        const lcFilename = filename.toLowerCase();
        const isDocx     = lcFilename.endsWith('.docx');
        const isPdf      = lcFilename.endsWith('.pdf');
        if (!isDocx && !isPdf) {
            res.status(400).json({ error: 'Only .pdf and .docx files are accepted' });
            return;
        }
        const fileType = isDocx ? 'docx' : 'pdf';
        const mimeType = isDocx
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/pdf';

        // Verify the decoded bytes actually match the claimed type — a mislabelled
        // extension or spoofed upload should not reach Storage or the DOCX converter.
        if (!fileSignatureMatches(fileBuffer, fileType)) {
            res.status(400).json({ error: `File content does not match its .${fileType} extension` });
            return;
        }

        // ---- Upload to Firebase Storage ----
        // Versioned suffix prevents a second upload (different file type) for the same
        // date from silently orphaning the first file in Storage — each gets its own path.
        const uploadId    = crypto.randomBytes(4).toString('hex');
        const storagePath = `huddles/${date}-${uploadId}.${fileType}`;

        // Capture the previous version's Storage path BEFORE overwriting the Firestore doc, so its
        // object can be deleted once the new metadata commits — versioned paths mean every re-upload
        // writes a NEW object. This read feeds ONLY that cleanup: the create-vs-notify decision is
        // made inside the metadata transaction below. Non-fatal: a failed read leaves the prior
        // object for pruneOldHuddles to reclaim.
        let prevStoragePath = null;
        try {
            const prevSnap = await getFirestore().collection('huddles').doc(date).get();
            if (prevSnap.exists) prevStoragePath = (prevSnap.data() || {}).storagePath || null;
        } catch (readErr) {
            console.warn('[ingestHuddle] Could not read previous huddle metadata (non-fatal, cleanup only):', fieldsOf(readErr).message);
        }

        try {
            const bucket = getStorage().bucket();
            const file   = bucket.file(storagePath);

            await file.save(fileBuffer, { contentType: mimeType });

            // A download-token URL, deliberately NOT a v4 signed URL: GCS caps v4 expiry at 7 DAYS,
            // which would 403 on huddles still inside the 3-month retention window (pruneOldHuddles).
            // The FILE behind it is a bearer URL — ARCHITECTURE.md EXC-007 — which getDocumentUrl's
            // short-lived links narrow. The bucket segment matches isSafeStorageUrl's allowlist.
            const downloadToken = crypto.randomUUID();
            await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: downloadToken } });
            const encodedPath = encodeURIComponent(storagePath);
            const storageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media&token=${downloadToken}`;

            // ---- Convert DOCX to HTML for in-app viewing ----
            // Converted at upload so the client never downloads the raw DOCX; the HTML is stored
            // beside the storage URL. A PDF needs no conversion.
            //
            // NOT FOR A LARGE .docx (functions-core-3). Mammoth inlines every picture as base64, so
            // one megabyte converts to ~1.4 million characters, seven times the cap below, and a file
            // near the upload cap costs a further 100–200 MiB at its peak — all thrown away. Over
            // MAX_DOCX_CONVERT_BYTES the file is stored and offered as a file, as after a failed
            // conversion.
            let htmlContent = null;
            if (isDocx && fileBuffer.length > MAX_DOCX_CONVERT_BYTES) {
                console.log(`[ingestHuddle] DOCX of ${fileBuffer.length} bytes — too large for its HTML to be kept; not converting`);
            } else if (isDocx) {
                try {
                    const mammoth = require('mammoth'); // M8: lazy-loaded only for DOCX conversion
                    const result = await mammoth.convertToHtml({ buffer: fileBuffer });
                    htmlContent  = result.value || null;
                    console.log(`[ingestHuddle] DOCX converted to HTML (${htmlContent ? htmlContent.length : 0} chars)`);
                    // A Huddle is a short daily briefing, so HTML over the cap is an anomaly: staff
                    // download the stored file instead.
                    if (htmlContent && htmlContent.length > MAX_HUDDLE_HTML_CHARS) {
                        console.warn(`[ingestHuddle] HTML too large (${htmlContent.length} chars) — discarding, staff will download from Storage`);
                        htmlContent = null;
                    }
                } catch (mammothErr) {
                    // Conversion failure is non-fatal — file still saved to Storage
                    console.warn('[ingestHuddle] mammoth conversion failed:', fieldsOf(mammothErr).message);
                }
            }

            // ---- Write Firestore metadata document ----
            /** @type {{ date: string, storageUrl: string, storagePath: string, fileType: string,
             *           uploadedAt: import('firebase-admin/firestore').FieldValue, uploadedBy: string, htmlContent?: string }} */
            const firestoreDoc = {
                date,
                storageUrl,
                storagePath,
                fileType,
                uploadedAt: FieldValue.serverTimestamp(),
                uploadedBy: 'power-automate',
            };
            if (htmlContent !== null) firestoreDoc.htmlContent = htmlContent;
            // Write the metadata AND learn what it replaced ATOMICALLY. A separate read-then-notify is
            // a check-then-act race: two concurrent Power Automate runs for one date both read
            // "absent" and BOTH fanned out a push. The transaction serialises them — whichever commits
            // first owns the notify; the other sees its upload and stays silent — and its own retry
            // recomputes against the latest committed state.
            //
            // READ THAT NARROWLY. The retry is safe because it happens INSIDE the transaction, which
            // re-reads and recomputes; idempotence alone does not make a rewrite safe. `upload-commit.js`
            // is the proof: an equally idempotent `set`, re-issued outside any transaction, overwrote a
            // competing upload's file reference. Do not cite this comment for a write that is not in one.
            //
            // A RE-RUN THAT FINDS ITS OWN RECORD WRITES NOTHING. Firestore re-runs the transaction after
            // a commit whose ANSWER was lost, and that attempt reads the record the first one wrote.
            // Setting it again is not harmless: Operations → Document links may have moved the link onto
            // a new key in between, and writing the first link back left a dead stored link
            // (doc-link-rotation.js). This path's uploadId is this request's, so a record naming it is
            // this ingest's own, whatever key it carries, and is left as it is. The answer is what the
            // attempt that wrote it saw, so a first upload is still announced. When no attempt after the
            // lost answer succeeds, the catch below finds the record the same way.
            /** @type {{ existed: boolean, replacedBy: any }} */
            let written = { existed: false, replacedBy: null };
            /** What the last attempt that WROTE saw before writing: a re-run's answer (above), and the catch's. @type {{ existed: boolean, replacedBy: any }|null} */
            let seenByWrite = /** @type {{ existed: boolean, replacedBy: any }|null} */ (null);
            const huddleRef = getFirestore().collection('huddles').doc(date);
            try {
                written = await getFirestore().runTransaction(async tx => {
                    const snap = await tx.get(huddleRef);
                    const cur = snap.exists ? (snap.data() || {}) : null;
                    // WHO wrote what this replaces is what separates a re-send from a new arrival.
                    const before = { existed: snap.exists, replacedBy: cur ? cur.uploadedBy : null };
                    // This ingest's own earlier attempt, committed: the same path, any key (above).
                    // (`?? before` cannot apply: only an attempt that wrote can have put this path here.)
                    if (cur && cur.storagePath === storagePath) return seenByWrite ?? before;
                    seenByWrite = before;
                    tx.set(huddleRef, firestoreDoc);
                    return before;
                });
            } catch (metaErr) {
                if (!isRetriableFirestoreError(metaErr)) {
                    // Definite non-commit — safe to delete the just-uploaded object so it isn't orphaned.
                    await bucket.file(storagePath).delete().catch(() => {});
                    throw metaErr;
                }
                // A RETRIABLE ERROR CAN FOLLOW A COMMIT THAT LANDED: the committing attempt may have lost
                // its answer, every retry after it failing too. Answering 500 would leave a live Huddle
                // unannounced — Power Automate's retry finds this flow's own record and stays silent as a
                // re-send. So READ, as upload-commit.js does. A record naming this request's storagePath
                // means the commit landed, and the ingest carries on with what that attempt saw. No
                // record, another path or a failed read is no answer: deleting the object could orphan a
                // record that did commit (staff tap a 404), so it is LEFT (the next upload's cleanup or
                // pruneOldHuddles supersedes it) and the error rethrown.
                const live = await huddleRef.get().then(snap => snap.data(), () => null);   // null: unread
                if (!live || live.storagePath !== storagePath) {
                    console.warn(`[ingestHuddle] metadata transaction failed (${fieldsOf(metaErr).code}) and ${live === null ? 'the record could not be read back' : 'the record does not name this upload'} — leaving new object in place (commit-ambiguous), not deleting`);
                    throw metaErr;
                }
                console.warn(`[ingestHuddle] metadata transaction failed (${fieldsOf(metaErr).code}), but its commit had landed — carrying on`);
                // Only an attempt that wrote can have put this path there, so seenByWrite is set.
                written = /** @type {{ existed: boolean, replacedBy: any }} */ (seenByWrite);
            }

            // New metadata committed — delete the previous version's object (best-effort;
            // a failure just leaves one stale file, superseded by the next upload).
            if (prevStoragePath && prevStoragePath !== storagePath) {
                await bucket.file(prevStoragePath).delete().catch(delErr =>
                    console.warn('[ingestHuddle] Old huddle object cleanup failed (non-fatal):', delErr.message));
            }
            // When the pre-upload read failed, a prior version for this date is left orphaned. Do NOT
            // sweep `huddles/<date>*` HERE: Power Automate can double-run a date, and a sweep could catch
            // a CONCURRENT ingest's just-committed object — a staff-visible 404, worse than the
            // invisible orphan. pruneOldHuddles reclaims it once the date ages out, only through
            // `sweepHuddleOrphans`, because a back-dated upload can land on an expired date while the
            // prune runs (huddle-retention.js).

            console.log(`[ingestHuddle] Uploaded ${fileType} for ${date} (${fileBuffer.length} bytes)`);

            // Sent here, before res.json(), so Cloud Run does not reclaim the container mid fan-out.
            // This is the authoritative path for Power Automate uploads: the onHuddleCreated trigger
            // skips them (uploadedBy === 'power-automate') to avoid double-notifying.
            //
            // WHETHER TO ANNOUNCE (functions-core-1). Two questions, both needed:
            //
            //  1. Is this a NEW arrival? Yes for a first upload under the date. No when it replaces
            //     this flow's OWN earlier upload — a retry or a concurrent double-run. But YES when it
            //     replaces a HAND upload: the card files under today and this flow under the day
            //     received, so a hand upload this morning shares its date with tonight's automatic one
            //     — the next day's plan. The price is one extra buzz when the flow delivers late a
            //     Huddle already uploaded by hand (the shared tag replaces the first notice). An unknown
            //     writer — no `uploadedBy` — stays silent.
            //  2. Is it the LATEST? A back-filled older date is kept, and announcing it as "Latest
            //     Huddle" would open the newer one staff already had (isLatestOfKind).
            const newArrival = !written.existed
                || (typeof written.replacedBy === 'string' && written.replacedBy !== '' && written.replacedBy !== 'power-automate');
            if (!newArrival) {
                console.log(`[ingestHuddle] Re-send / concurrent duplicate of this flow's own upload for ${date} — not re-notifying`);
            } else if (!(await isLatestOfKind('huddles', date))) {
                console.log(`[ingestHuddle] ${date} is older than the latest Huddle — stored, not announced as "Latest"`);
            } else {
                try {
                    await sendHuddlePushNotifications(date, VAPID_PRIVATE_KEY);
                } catch (pushErr) {
                    console.warn('[ingestHuddle] Push notifications failed (non-fatal):', fieldsOf(pushErr).message);
                }
            }

            // Best-effort prune of anything older than 3 months. Awaited, because Cloud Run may reclaim
            // the container the moment res.json() returns; never blocks success.
            try {
                await pruneOldHuddles(date, { db: getFirestore(), bucket: getStorage().bucket(), nowInLondon });
            } catch (pruneErr) {
                console.warn('[ingestHuddle] Huddle prune failed (non-fatal):', fieldsOf(pruneErr).message);
            }

            res.status(200).json({ success: true, date, storageUrl });

        } catch (err) {
            console.error('[ingestHuddle] Upload failed:', err);
            res.status(500).json({ error: 'Upload failed — check function logs' });
        }
    }
);

    return ingestHuddle;
}

module.exports = { buildIngestHuddle };

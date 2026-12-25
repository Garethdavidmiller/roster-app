/**
 * functions/huddle-ingest.js — ingestHuddle, the Daily Huddle upload from Power Automate, server to server (bearer
 * HUDDLE_SECRET). ./documents.js builds it; index.js re-exports it under the same name.
 *
 * A factory, as documents.js is. `isLatestOfKind` and `sendHuddlePushNotifications` arrive as arguments and stay in
 * documents.js beside HUDDLE_PUSH_PAUSED: one send, one switch, whichever door the Huddle came in by. The prune and
 * what it may delete: ./huddle-retention.js.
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
 * The codes the Admin SDK runs a transaction again on (`isRetryableTransactionError`, @google-cloud/firestore), so the
 * ones a commit that LANDED can still end in: CANCELLED, UNKNOWN, DEADLINE_EXCEEDED, RESOURCE_EXHAUSTED, ABORTED,
 * INTERNAL, UNAVAILABLE and UNAUTHENTICATED, with 409, its newer spelling of ABORTED. The browser's own list is
 * documents-client.js's.
 */
const COMMIT_UNKNOWN_CODES = new Set([1, 2, 4, 8, 10, 13, 14, 16, 409]);

/** What a Huddle upload found under its date: whether a record was there, and who wrote it.
 *  @typedef {{ existed: boolean, replacedBy: any }} Replaced */

/** @param {string} c */
const isControl = (c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f;

/**
 * Compare BYTE lengths, not character counts: a multi-byte character can match in count but not in bytes, and
 * timingSafeEqual throws on a length mismatch.
 * @param {string} given @param {string} expected
 */
function sameBytes(given, expected) {
    const a = Buffer.from(given), b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Why the request's date and filename cannot be used, in the 400's words — or null.
 * @param {string} date @param {string} filename @param {string} latest  London's tomorrow @returns {string|null}
 */
function metadataProblem(date, filename, latest) {
    if (!date || !filename) return 'Missing required headers: x-huddle-date, x-huddle-filename';
    if (!parseStrictIsoDate(date)) return 'Invalid date — expected a real YYYY-MM-DD calendar date';
    // No later than London's tomorrow, the bound the manual card holds. A far-future date would be "the latest" for
    // every Huddle after it: shown in their place, and silencing every notice until somebody deleted it.
    if (date > latest) return 'Date is in the future — a Huddle is filed under the day it was received';
    return null;
}

/**
 * The file in the request body, and what it is — or the refusal to answer with.
 * @param {string} body  base64, which Power Automate may wrap at 76 characters @param {string} filename
 * @param {number} maxBytes
 * @returns {{ buffer: Buffer, fileType: 'docx'|'pdf' } | { status: number, error: string }}
 */
function decodeFile(body, filename, maxBytes) {
    const base64 = body.replace(/\s+/g, '');
    if (!base64) return { status: 400, error: 'Request body is empty' };
    // Buffer.from silently ignores invalid characters rather than throwing.
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return { status: 400, error: 'Body must be valid base64' };
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0) return { status: 400, error: 'Decoded file is empty' };
    if (buffer.length > maxBytes) return { status: 413, error: `File exceeds ${maxBytes / (1024 * 1024)} MB limit` };

    const fileType = /** @type {const} */ (['docx', 'pdf']).find((t) => filename.toLowerCase().endsWith(`.${t}`));
    if (!fileType) return { status: 400, error: 'Only .pdf and .docx files are accepted' };
    // A mislabelled or spoofed upload must not reach Storage or the DOCX converter.
    if (!fileSignatureMatches(buffer, fileType)) return { status: 400, error: `File content does not match its .${fileType} extension` };
    return { buffer, fileType };
}

/**
 * The Storage path of the version this upload replaces, read BEFORE the doc is overwritten so its object can be deleted
 * once the new metadata commits. It feeds ONLY that cleanup: whether to notify is decided inside the metadata
 * transaction (`commitMetadata`). A failed read leaves the prior object for pruneOldHuddles.
 * @param {string} date @returns {Promise<string|null>}
 */
async function previousStoragePath(date) {
    try {
        const prevSnap = await getFirestore().collection('huddles').doc(date).get();
        return prevSnap.exists ? (prevSnap.data() || {}).storagePath || null : null;
    } catch (readErr) {
        console.warn('[ingestHuddle] Could not read previous huddle metadata (non-fatal, cleanup only):', fieldsOf(readErr).message);
        return null;
    }
}

/**
 * Save the file, and answer the link staff open it by: a download-token URL, NOT a v4 signed URL — v4 expiry is capped
 * at 7 DAYS, which would 403 on huddles still inside the 3-month retention window. It is a bearer URL (ARCHITECTURE.md
 * EXC-007), which getDocumentUrl's short-lived links narrow. The bucket segment must match isSafeStorageUrl's
 * allowlist.
 * @param {ReturnType<ReturnType<typeof getStorage>['bucket']>} bucket @param {string} storagePath
 * @param {Buffer} buffer @param {'docx'|'pdf'} fileType @returns {Promise<string>}
 */
async function storeFile(bucket, storagePath, buffer, fileType) {
    const file = bucket.file(storagePath);
    await file.save(buffer, { contentType: fileType === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf' });
    const downloadToken = crypto.randomUUID();
    await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: downloadToken } });
    return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;
}

/**
 * Is this upload a NEW arrival, so worth announcing? No when it replaces this flow's OWN earlier upload (a retry or a
 * concurrent double-run). But YES when it replaces a HAND upload: the card files under today and this flow under the
 * day received, so a hand upload this morning shares its date with tonight's automatic one, the next day's plan. The
 * price is one extra buzz when the flow delivers late a Huddle already uploaded by hand. An unknown writer — no
 * `uploadedBy` — stays silent.
 * @param {Replaced} written
 */
function isNewArrival({ existed, replacedBy }) {
    return !existed || (typeof replacedBy === 'string' && replacedBy !== '' && replacedBy !== 'power-automate');
}

/**
 * Build the ingestHuddle endpoint. Called once, from buildDocumentEndpoints.
 * @param {object} deps
 * @param {import('firebase-functions/params').SecretParam} deps.HUDDLE_SECRET
 * @param {import('firebase-functions/params').SecretParam} deps.VAPID_PRIVATE_KEY
 * @param {(req: any, res: any, logTag: string) => Promise<string|null>} deps.readRawBody  null once it has answered
 * @param {() => { year: number, month: number, day: number }} deps.nowInLondon  a 0-based month, as `Date` takes it
 * @param {number}   deps.MAX_FILE_BYTES
 * @param {number}   deps.MAX_HUDDLE_HTML_CHARS
 * @param {(collectionName: string, date: string) => Promise<boolean>} deps.isLatestOfKind
 * @param {(huddleDate: string, vapidPrivate: any) => Promise<void>} deps.sendHuddlePushNotifications
 */
function buildIngestHuddle({
    HUDDLE_SECRET, VAPID_PRIVATE_KEY, readRawBody, nowInLondon,
    MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS, isLatestOfKind, sendHuddlePushNotifications,
}) {

    // The largest .docx converted to HTML (`docxToHtml`). An ordinary Huddle is tens of kilobytes.
    const MAX_DOCX_CONVERT_BYTES = 2 * 1024 * 1024;

    /** London's tomorrow as YYYY-MM-DD — the latest date a Huddle may be filed under. */
    function londonTomorrowIso() {
        const { year, month, day } = nowInLondon();
        return new Date(Date.UTC(year, month, day + 1)).toISOString().slice(0, 10);
    }

    /**
     * A .docx as HTML for in-app viewing, stored beside the storage URL so the client never downloads the raw DOCX.
     * Null where there is none to keep: the file is then offered as a file.
     *
     * NOT FOR A LARGE .docx. Mammoth inlines every picture as base64, so one megabyte becomes ~1.4 million characters,
     * seven times MAX_HUDDLE_HTML_CHARS, and a file near the upload cap costs a further 100–200 MiB at its peak — all
     * thrown away.
     * @param {Buffer} buffer @returns {Promise<string|null>}
     */
    async function docxToHtml(buffer) {
        if (buffer.length > MAX_DOCX_CONVERT_BYTES) {
            console.log(`[ingestHuddle] DOCX of ${buffer.length} bytes — too large for its HTML to be kept; not converting`);
            return null;
        }
        try {
            const mammoth = require('mammoth'); // M8: lazy-loaded only for DOCX conversion
            const result = await mammoth.convertToHtml({ buffer });
            const htmlContent = result.value || null;
            console.log(`[ingestHuddle] DOCX converted to HTML (${htmlContent ? htmlContent.length : 0} chars)`);
            if (htmlContent && htmlContent.length > MAX_HUDDLE_HTML_CHARS) {
                console.warn(`[ingestHuddle] HTML too large (${htmlContent.length} chars) — discarding, staff will download from Storage`);
                return null;
            }
            return htmlContent;
        } catch (mammothErr) {
            // Non-fatal: the file is still saved to Storage.
            console.warn('[ingestHuddle] mammoth conversion failed:', fieldsOf(mammothErr).message);
            return null;
        }
    }

    /**
     * Write the metadata AND learn what it replaced ATOMICALLY. With a separate read and notify, two concurrent Power
     * Automate runs for one date both read "absent" and BOTH fan out a push. The transaction serialises them: whichever
     * commits first owns the notify, and its own retry recomputes against the latest committed state.
     *
     * READ THAT NARROWLY: the retry is safe because the transaction re-reads. An equally idempotent `set` re-issued
     * outside one can overwrite a competing upload's file reference (`upload-commit.js`).
     *
     * A RE-RUN THAT FINDS ITS OWN RECORD WRITES NOTHING. Firestore re-runs the transaction after a commit whose ANSWER
     * was lost, and setting the record again is not harmless: Operations → Document links may have moved the link onto
     * a new key in between, and writing the first link back leaves a dead one (doc-link-rotation.js). The path's
     * uploadId is this request's, so a record naming it is this ingest's own, whatever key it carries. The answer is
     * what the attempt that wrote it saw, so a first upload is still announced.
     * @param {ReturnType<ReturnType<typeof getStorage>['bucket']>} bucket  holds the object just uploaded
     * @param {string} date @param {string} storagePath @param {Record<string, unknown>} record
     * @returns {Promise<Replaced>}
     */
    async function commitMetadata(bucket, date, storagePath, record) {
        /** What the last attempt that WROTE saw before writing. @type {Replaced|null} */
        let seenByWrite = /** @type {Replaced|null} */ (null);
        const huddleRef = getFirestore().collection('huddles').doc(date);
        try {
            return await getFirestore().runTransaction(async tx => {
                const snap = await tx.get(huddleRef);
                const cur = snap.exists ? (snap.data() || {}) : null;
                const before = { existed: snap.exists, replacedBy: cur ? cur.uploadedBy : null };
                // This ingest's own earlier attempt, committed: the same path, any key (above). (`?? before` cannot
                // apply: only an attempt that wrote can have put this path here.)
                if (cur && cur.storagePath === storagePath) return seenByWrite ?? before;
                seenByWrite = before;
                tx.set(huddleRef, record);
                return before;
            });
        } catch (metaErr) {
            const { code } = fieldsOf(metaErr);
            // A FAILED TRANSACTION MAY HAVE COMMITTED, its answer lost and every retry failing too. A 500 would leave a
            // live Huddle unannounced: Power Automate's retry finds this flow's own record and stays silent. So READ:
            // a record naming this request's storagePath means the commit landed.
            const live = await huddleRef.get().then(snap => snap.data() ?? {}, () => null);   // null: unread
            if (live?.storagePath === storagePath) {
                console.warn(`[ingestHuddle] metadata transaction failed (${code}), but its commit had landed — carrying on`);
                return /** @type {Replaced} */ (seenByWrite);
            }
            // The object goes only when the record was read AND no commit can still be on its way: deleting one a
            // record comes to name is a 404 for whoever taps it, where a stray file costs storage.
            if (live && !COMMIT_UNKNOWN_CODES.has(/** @type {number} */ (code))) await bucket.file(storagePath).delete().catch(() => {});
            else console.warn(`[ingestHuddle] metadata transaction failed (${code}) and ${live ? 'the record does not name this upload' : 'the record could not be read back'} — leaving new object in place (commit-ambiguous), not deleting`);
            throw metaErr;
        }
    }

    /**
     * WHETHER TO ANNOUNCE: only a NEW arrival (`isNewArrival`) that is also the LATEST — a back-filled older date
     * announced as "Latest" would open the newer one staff already had.
     * @param {string} date @param {Replaced} written @returns {Promise<boolean>}
     */
    async function worthAnnouncing(date, written) {
        if (!isNewArrival(written)) {
            console.log(`[ingestHuddle] Re-send / concurrent duplicate of this flow's own upload for ${date} — not re-notifying`);
            return false;
        }
        if (!(await isLatestOfKind('huddles', date))) {
            console.log(`[ingestHuddle] ${date} is older than the latest Huddle — stored, not announced as "Latest"`);
            return false;
        }
        return true;
    }

/**
 * POST /ingestHuddle — called by Power Automate when a Huddle email arrives.
 *
 * Request headers:
 *   Authorization:    Bearer <HUDDLE_SECRET>
 *   Content-Type:     text/plain
 *   X-Huddle-Date:    YYYY-MM-DD   (London date of the huddle)
 *   X-Huddle-Filename: huddle.pdf  (original filename — detects pdf vs docx)
 * Request body: the raw base64 file content as plain text (Power Automate's contentBytes, no JSON wrapper).
 * Success response (200): { "success": true, "date": "2026-03-19", "storageUrl": "https://..." }
 */
const ingestHuddle = onRequest(
    {
        secrets:       [HUDDLE_SECRET, VAPID_PRIVATE_KEY],
        region:        REGION,
        cors:          false,
        timeoutSeconds: 60,
        // Declared, not the platform's 256 MiB: a file at the upload cap is held as the base64 body, its text and the
        // decoded bytes at once — measured near 270 MiB before the Storage and Firestore clients.
        memory:        '512MiB',
        concurrency:   1,   // one file at a time in each copy: two at the size limit together would not fit in its memory
    },
    async (req, res) => {

        if (req.method !== 'POST') {
            res.status(405).json({ error: 'Method not allowed' });
            return;
        }

        // A BLANK OR MALFORMED SECRET IS A DEPLOYMENT FAULT, answered 503 before any compare: an empty secret would
        // make the expected header the bare "Bearer ", which anybody could send. Trimmed, because a newline picked up
        // when the secret was piped in can never arrive in a header, so it would only refuse the real caller; nor can a
        // control character left inside it.
        const secret = String(HUDDLE_SECRET.value() || '').trim();
        if (!secret || [...secret].some(isControl)) {
            console.error(`[ingestHuddle] HUDDLE_SECRET is ${secret ? 'malformed' : 'not configured'}`);
            res.status(503).json({ error: 'Huddle ingest is not configured' });
            return;
        }
        const match = sameBytes(req.headers['authorization'] || '', `Bearer ${secret}`);
        if (!match) {
            res.status(401).json({ error: 'Unauthorised' });
            return;
        }

        const date     = headerText(req, 'x-huddle-date').trim();
        const filename = headerText(req, 'x-huddle-filename').trim();

        const badMetadata = metadataProblem(date, filename, londonTomorrowIso());
        if (badMetadata) {
            res.status(400).json({ error: badMetadata });
            return;
        }

        // Base64 plain text bypasses the JSON body-size limit; readRawBody size-caps it.
        const base64Content = await readRawBody(req, res, 'ingestHuddle');
        if (base64Content === null) return;   // helper already sent the 413/400 response

        console.log(`[ingestHuddle] base64 length received: ${base64Content.length}`);

        const upload = decodeFile(base64Content, filename, MAX_FILE_BYTES);
        if ('error' in upload) {
            res.status(upload.status).json({ error: upload.error });
            return;
        }
        const { buffer: fileBuffer, fileType } = upload;

        // A versioned suffix: a second upload for the same date must not overwrite or silently orphan the first's file.
        const uploadId    = crypto.randomBytes(4).toString('hex');
        const storagePath = `huddles/${date}-${uploadId}.${fileType}`;

        const prevStoragePath = await previousStoragePath(date);

        try {
            const bucket = getStorage().bucket();
            const storageUrl = await storeFile(bucket, storagePath, fileBuffer, fileType);
            const htmlContent = fileType === 'docx' ? await docxToHtml(fileBuffer) : null;

            const written = await commitMetadata(bucket, date, storagePath, {
                date,
                storageUrl,
                storagePath,
                fileType,
                uploadedAt: FieldValue.serverTimestamp(),
                uploadedBy: 'power-automate',
                ...(htmlContent !== null ? { htmlContent } : {}),
            });

            // Metadata committed: delete the previous version's object. A failure just leaves one stale file.
            if (prevStoragePath && prevStoragePath !== storagePath) {
                await bucket.file(prevStoragePath).delete().catch(delErr =>
                    console.warn('[ingestHuddle] Old huddle object cleanup failed (non-fatal):', delErr.message));
            }
            // When the pre-upload read failed, a prior version is left orphaned. Do NOT sweep `huddles/<date>*` HERE:
            // Power Automate can double-run a date, and a sweep could catch a CONCURRENT ingest's just-committed
            // object, a staff-visible 404. pruneOldHuddles reclaims it later, only through `sweepHuddleOrphans`
            // (huddle-retention.js).

            console.log(`[ingestHuddle] Uploaded ${fileType} for ${date} (${fileBuffer.length} bytes)`);

            // Before res.json(), or Cloud Run may reclaim the container mid fan-out. onHuddleCreated skips this flow's
            // uploads, so this is their only notice.
            if (await worthAnnouncing(date, written)) {
                try {
                    await sendHuddlePushNotifications(date, VAPID_PRIVATE_KEY);
                } catch (pushErr) {
                    console.warn('[ingestHuddle] Push notifications failed (non-fatal):', fieldsOf(pushErr).message);
                }
            }

            // Awaited for the same reason; a failure never blocks success.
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

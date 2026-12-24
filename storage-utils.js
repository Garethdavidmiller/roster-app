// @ts-check
/**
 * storage-utils.js — pure helpers for the Firebase Storage upload/open paths. No imports, so unit-testable in Node;
 * firebase-client.js re-exports these.
 *
 * Owns: `isSafeStorageUrl` (the download-URL allowlist — a security control), `resolveDocumentOpenUrl` (which url a
 * document opens with), the Word-open wrapper, the retention cutoff and the Storage path/type helpers. Not the upload
 * sequence (documents-client.js).
 */

/** This project's Storage buckets. A download URL must live under one of these. */
const STORAGE_BUCKETS = ['myb-roster.appspot.com', 'myb-roster.firebasestorage.app'];

/**
 * Microsoft's Office Online viewer: a browser cannot render a .docx, so a raw URL just downloads. Full-page
 * `view.aspx`, NOT the iframe-only `embed.aspx`: it opens as a top-level tab, so CSP needs no framed third party.
 */
const OFFICE_VIEWER_BASE = 'https://view.officeapps.live.com/op/view.aspx?src=';

/**
 * True only for HTTPS URLs on a Firebase Storage hostname this app uses, under one of THIS project's buckets. Guards
 * every document opener against malformed Firestore data, a compromised admin account, or a future rule mistake.
 *
 * The bucket segment MUST be anchored with a trailing '/': a bare prefix would also match an attacker-registered
 * bucket named 'myb-rosterX' (bucket names are global).
 * @param {unknown} url
 * @returns {boolean}
 */
export function isSafeStorageUrl(url) {
    if (typeof url !== 'string' || !url) return false;
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') return false;
        // Firebase download URLs are …/v0/b/<bucket>/o/<path>; GCS URLs are storage.googleapis.com/<bucket>/<path>.
        if (parsed.hostname === 'firebasestorage.googleapis.com') return STORAGE_BUCKETS.some(b => parsed.pathname.startsWith(`/v0/b/${b}/`));
        if (parsed.hostname === 'storage.googleapis.com')         return STORAGE_BUCKETS.some(b => parsed.pathname.startsWith(`/${b}/`));
        return false;
    } catch (_) { return false; }
}

/**
 * Is this upload a Word (.docx) file? Extension OR the exact docx MIME: a .docx picked with no extension (cloud / Android
 * pickers) must not be taken for a PDF, and Android often reports a named one as application/zip or octet-stream. Asked by
 * the card, the Huddle's converter and the upload itself, so all three agree.
 * @param {File} file
 * @returns {boolean}
 */
export function isDocxUpload(file) {
    return file.name.toLowerCase().endsWith('.docx')
        || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
}

/**
 * A .docx wrapped to OPEN in the browser. The URL must already have passed `isSafeStorageUrl`: the viewer fetches
 * whatever `src` you give it.
 * @param {string} storageUrl - a Firebase Storage download URL
 * @returns {string}
 */
export function officeViewerUrl(storageUrl) {
    return OFFICE_VIEWER_BASE + encodeURIComponent(storageUrl);
}

/**
 * How close to its expiry a signed url stops being chosen: the Office viewer fetches a .docx server-side AFTER the
 * tap.
 */
export const SIGNED_URL_MARGIN_MS = 60_000;

/**
 * WHICH URL a document opens with, and what to wrap it in — ONE PURE FUNCTION, because three surfaces open these
 * documents and a security fallback implemented three times is wrong in at least one.
 *
 * ── THE RULE ──
 * Prefer the SIGNED url (`getDocumentUrl` — 15 minutes); fall back to the stored permanent one. Both are checked by
 * `isSafeStorageUrl` *here*, so no caller reaches `window.open` past the allowlist.
 *
 * ── THE FALLBACK IS THE POINT, NOT A CONVENIENCE ──
 * Signing can answer 503, 403 or 404, or time out, and in EVERY case a member must still open the document — so an
 * absent `signed` is ordinary input, not an error. Only when NEITHER url is usable is null returned, and the caller
 * must say so.
 * @param {{ signed?: any, stored?: string|null, fileType?: string|null, storagePath?: string|null }} doc
 *   `signed` is `{ url, expiresAt, fileType, storagePath }` (document-url.js); anything else is "none". `storagePath`
 *   is the path of the document the CALLER is holding.
 * @param {number} [now]  epoch ms — resolve at the TAP, so an expired link is never opened
 * @returns {{ url: string, signed: boolean } | null} null when nothing safe is available
 */
export function resolveDocumentOpenUrl({ signed, stored, fileType, storagePath }, now = Date.now()) {
    const s = signed && typeof signed === 'object' ? signed : null;
    // STILL LIVE AT THE TAP, not merely when minted. Resolve inside the click handler, synchronously, so the gesture
    // survives.
    // THE SAME FILE, not merely the same kind: the server signs whatever is latest when IT looks, so an upload since
    // Firestore was read would make the button open a different document from the one it describes. A url for any
    // other file, or one naming none, is passed over for the stored url.
    const sameFile = !!s && typeof s.storagePath === 'string' && s.storagePath !== '' && s.storagePath === storagePath;
    const fresh = sameFile && isSafeStorageUrl(s.url)
        && typeof s.expiresAt === 'number' && now < s.expiresAt - SIGNED_URL_MARGIN_MS;
    const pick = fresh ? { url: /** @type {string} */ (s.url), signed: true, type: s.fileType || fileType }
        : isSafeStorageUrl(stored) ? { url: /** @type {string} */ (stored), signed: false, type: fileType }
        : null;
    if (!pick) return null;
    // The wrap is applied AFTER the choice, and the type belongs to the CHOSEN url: the server's for a signed one,
    // the document's for a stored one.
    return { url: pick.type === 'docx' ? officeViewerUrl(pick.url) : pick.url, signed: pick.signed };
}

/**
 * The "YYYY-MM-DD" retention cutoff six months before `now`; documents dated strictly before it are pruned. The day
 * is clamped to the target month's last: a bare `setMonth()` overflows (31 Aug → "31 Feb" → 3 Mar) and would delete
 * documents early.
 * @param {Date} now
 * @returns {string}
 */
export function sixMonthCutoffISO(now) {
    const tm = now.getMonth() - 6;
    const daysInTargetMonth = new Date(now.getFullYear(), tm + 1, 0).getDate();
    const cutoff = new Date(now.getFullYear(), tm, Math.min(now.getDate(), daysInTargetMonth));
    return `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
}

/**
 * The Storage object path of a document uploaded BEFORE the versioned-path scheme (no fileType means a PDF). ONE RULE
 * for the two places that decide which old object to DELETE (the upload and `pruneOldDocs`): a drift silently orphans
 * a file, or removes the wrong one. `||`, not `??`: `fileType: ''` must fall back to 'pdf' too.
 * @param {string} collectionName - 'huddles' | 'circulars' | 'newsletters'
 * @param {string} dateId         - the doc id, "YYYY-MM-DD"
 * @param {string} [fileType]     - the legacy doc's stored fileType, if any
 * @returns {string}
 */
export function legacyDocPath(collectionName, dateId, fileType) {
    return `${collectionName}/${dateId}.${fileType || 'pdf'}`;
}

/**
 * The VERSIONED Storage object path for an upload. The suffix keeps the OLD file alive until Firestore commits.
 *
 * Two properties callers rely on, both pinned by tests:
 *  · it starts with `{collection}/{date}-`: the server-side huddle prune (functions/huddle-retention.js) deletes only
 *    under that prefix, so any other path would never be reclaimed;
 *  · the uploadId is generated at the CALL site, never here, so this stays pure.
 * @param {string} collectionName
 * @param {string} date       - "YYYY-MM-DD"
 * @param {string} uploadId   - short random suffix, caller-generated
 * @param {string} fileType   - 'pdf' | 'docx'
 * @returns {string}
 */
export function versionedDocPath(collectionName, date, uploadId, fileType) {
    return `${collectionName}/${date}-${uploadId}.${fileType}`;
}

/**
 * The upload Content-Type, set EXPLICITLY on every upload: Android sometimes reports a .docx as application/zip,
 * which trips the Storage content-type rule. (functions/huddle-ingest.js holds the same map; CommonJS cannot import
 * this.)
 * @param {'pdf'|'docx'} fileType
 * @returns {string}
 */
export function uploadMimeType(fileType) {
    return fileType === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf';
}

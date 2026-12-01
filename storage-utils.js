// @ts-check
/**
 * storage-utils.js — pure helpers for the Firebase Storage upload/open paths.
 *
 * Extracted from firebase-client.js so they can be unit-tested directly: firebase-client.js
 * statically imports the Firebase SDK from the gstatic CDN, which is unloadable in a Node test,
 * so anything that lives there is only testable behind a mock. These functions have NO imports
 * (no Firebase, no DOM state) — import them here and re-export from firebase-client.js.
 *
 * Owns: `isSafeStorageUrl` (the download-URL allowlist — a security control), `resolveDocumentOpenUrl`
 * (which url a document opens with), `isDocxUpload`, `officeViewerUrl` (the Word-open wrapper), the
 * retention cutoff and the Storage path/type helpers. Does NOT own the upload sequence
 * (documents-client.js).
 */

/** This project's Storage buckets. A download URL must live under one of these. */
const STORAGE_BUCKETS = ['myb-roster.appspot.com', 'myb-roster.firebasestorage.app'];

/**
 * Microsoft's Office Online viewer, full-page variant. A browser has no native renderer for a
 * .docx, so opening a raw .docx download URL just downloads the file to the device; handing the
 * URL to this viewer instead renders the document (with its images) in the browser. Full-page
 * `view.aspx` — NOT the iframe-only `embed.aspx` — because we open it as a top-level tab / in-app
 * Custom Tab (the same way PDFs already open), which keeps CSP untouched (no framed third party).
 */
const OFFICE_VIEWER_BASE = 'https://view.officeapps.live.com/op/view.aspx?src=';

/**
 * True only for HTTPS URLs on a Firebase Storage hostname this app uses, under one of THIS
 * project's buckets. Single source of truth for "is this download URL safe to open in a new tab" —
 * guards against malformed Firestore data, a compromised admin account, or a future rule mistake
 * pointing a Huddle/Circular/Newsletter button at an arbitrary URL. Used by the nav-panel openers,
 * the doc viewer, and the Huddle viewer's "Open" button.
 *
 * The bucket segment MUST be anchored with a trailing '/' — a bare prefix ('/myb-roster') would also
 * match an attacker-registered global bucket named 'myb-rosterX' (GCS bucket names are globally
 * unique and unclaimed variants can be registered), defeating the whole check.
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
 * True if this upload should be treated as a Word (.docx) file. Matches the accept predicate
 * (`isDocxFile` in doc-upload.js, which huddle.js uses too) — extension OR the exact docx MIME — so
 * upload-side type detection agrees with what the picker accepted. Detecting by extension alone
 * would mis-classify a .docx picked with a correct MIME but a name lacking the extension (cloud /
 * Android content-URI pickers) as a PDF, then reject it at the signature check.
 * @param {File} file
 * @returns {boolean}
 */
export function isDocxUpload(file) {
    return file.name.toLowerCase().endsWith('.docx')
        || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
}

/**
 * Wrap a document download URL in Microsoft's Office Online viewer so a Word (.docx) circular /
 * newsletter OPENS and renders in the browser (with images) instead of downloading. PDFs never
 * need this — they render inline — so only call it for a `fileType === 'docx'` document. The URL
 * should already have passed `isSafeStorageUrl` (the viewer fetches whatever `src` you give it).
 * @param {string} storageUrl - a Firebase Storage download URL
 * @returns {string} an Office Online viewer URL that renders the document
 */
export function officeViewerUrl(storageUrl) {
    return OFFICE_VIEWER_BASE + encodeURIComponent(storageUrl);
}

/**
 * How close to its expiry a signed url stops being chosen. The Office viewer fetches a .docx
 * server-side AFTER the tap, so a url with seconds left can lapse between the tap and the fetch.
 */
export const SIGNED_URL_MARGIN_MS = 60_000;

/**
 * WHICH URL a document opens with, and what to wrap it in — the whole decision, in one place.
 *
 * ── WHY THIS IS PURE, AND WHY IT IS ONE FUNCTION (v24.19) ───────────────────────────────────────
 *
 * Three surfaces open these documents: the nav drawer (all three kinds), `calendar-doc-viewer.js`
 * (Circular / Newsletter) and `calendar-huddle-viewer.js`. Until now each read `storageUrl` and
 * applied the `.docx` wrap itself, which was three copies of a two-line rule. Adding the short-lived
 * URL would have made it three copies of a FOUR-line rule including a security fallback, and a
 * fallback implemented three times is a fallback that is wrong in at least one of them.
 *
 * ── THE RULE ────────────────────────────────────────────────────────────────────────────────────
 *
 * Prefer the SIGNED url (`getDocumentUrl`, v24.16 — 15 minutes, bounded). Fall back to the stored
 * permanent one. Both are checked by `isSafeStorageUrl` *here*, so a caller cannot skip the
 * allowlist by passing something through: the signed URL arrives from our own Function over HTTPS,
 * but it is still a URL this app is about to hand to `window.open`, and the one thing the allowlist
 * exists for is that no path reaches that call unchecked.
 *
 * ── THE FALLBACK IS THE POINT, NOT A CONVENIENCE ────────────────────────────────────────────────
 *
 * The signing endpoint cannot work until an IAM grant is in place, and answers 503 without it. It
 * can also 403 a session whose claim has lapsed, 404 before anything is published, or simply time
 * out. In EVERY one of those cases a member must still be able to open the document exactly as they
 * could before — so `signed` being absent is an ordinary, expected input here, not an error. The
 * only state this function refuses is one where NEITHER url is usable, which means the document
 * genuinely cannot be opened and the caller must say so rather than open something.
 *
 * @param {{ signed?: any, stored?: string|null, fileType?: string|null, storagePath?: string|null }} doc
 *   `signed` is `{ url, expiresAt, fileType, storagePath }` (or a bare url string, treated as not
 *   expiring). `storagePath` is the path of the document the CALLER is holding.
 * @param {number} [now]  epoch ms — resolve at the TAP, so an expired link is never opened
 * @returns {{ url: string, signed: boolean } | null} null when nothing safe is available
 */
export function resolveDocumentOpenUrl({ signed, stored, fileType, storagePath }, now = Date.now()) {
    // `signed` is `{ url, expiresAt, fileType }` from document-url.js (v24.23). A bare string is
    // still accepted — treated as having no expiry — so older call shapes and tests keep working.
    const s = typeof signed === 'string' ? { url: signed, expiresAt: Infinity, fileType: null }
        : (signed && typeof signed === 'object' ? signed : null);
    // STILL LIVE AT THE TAP, not merely when minted (v24.23). Callers resolve inside the click
    // handler — synchronously, so the gesture survives — and a url within a minute of expiry is
    // passed over for the stored one, because the Office viewer's own fetch happens after the tap.
    // THE SAME FILE, not merely the same kind (v24.33, external review of v24.32). The server signs
    // whatever is latest when IT looks, and the caller is holding whatever was latest when Firestore
    // was read; an upload between the two made them different files, and the button described one
    // document while opening another. The server now says which file it signed, and a url for any
    // other file is passed over for this document's own stored url. A server from before v24.33
    // says nothing (`storagePath` absent) and is trusted as it always was, so the two halves can
    // deploy in either order. A document with no storagePath cannot be the one signed — the
    // server refuses to sign without one — so a signed url never matches it.
    const sameFile = !s || typeof s.storagePath !== 'string' || s.storagePath === storagePath;
    const fresh = !!s && sameFile && isSafeStorageUrl(s.url)
        && typeof s.expiresAt === 'number' && now < s.expiresAt - SIGNED_URL_MARGIN_MS;
    const pick = fresh ? { url: /** @type {string} */ (s.url), signed: true, type: s.fileType || fileType }
        : isSafeStorageUrl(stored) ? { url: /** @type {string} */ (stored), signed: false, type: fileType }
        : null;
    if (!pick) return null;
    // A browser has no renderer for a .docx, so opening it directly just downloads the file. The
    // wrap is applied AFTER the choice, so a signed url reaches the Office viewer the same way a
    // stored one does — that is what makes the cutover invisible to a reader. The type is the one
    // that belongs to the CHOSEN url: the server's for a signed one, the document's for a stored one.
    return { url: pick.type === 'docx' ? officeViewerUrl(pick.url) : pick.url, signed: pick.signed };
}


/**
 * The "YYYY-MM-DD" retention cutoff six months before `now` — documents dated strictly before
 * it are pruned (circulars/newsletters keep 6 months). Extracted from `pruneOldDocs` (doc-retention.js) so the
 * fiddly month-underflow clamp is unit-testable: `setMonth()`/a bare `getMonth()-6` overflows on
 * a month-end date that doesn't exist 6 months prior (e.g. 31 Aug → "31 Feb" → 3 Mar), which
 * would prematurely delete docs only ~5 months and 29+ days old. Clamping the day to the target
 * month's last valid day prevents that. Pure — pass `new Date()` at the call site.
 * @param {Date} now
 * @returns {string} cutoff date as "YYYY-MM-DD"
 */
export function sixMonthCutoffISO(now) {
    const tm = now.getMonth() - 6;
    const daysInTargetMonth = new Date(now.getFullYear(), tm + 1, 0).getDate();
    const cutoff = new Date(now.getFullYear(), tm, Math.min(now.getDate(), daysInTargetMonth));
    return `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
}

/**
 * The Storage object path for a document uploaded BEFORE the versioned-path scheme (v13.99) —
 * a fixed `{collection}/{date}.{ext}` per date, honouring the doc's own fileType with a 'pdf'
 * default (DOCX support postdates storagePath, so a legacy doc with no fileType is a PDF).
 *
 * ONE RULE, previously written twice (v20.55). The upload engine derived it with `?? 'pdf'`
 * and `pruneOldDocs` with `|| 'pdf'` — semantically different spellings (`??` keeps an empty
 * string, `||` replaces it) of what must be one answer, in the two places that decide which old
 * Storage object to DELETE. A drift here doesn't error: it quietly orphans a file, or worse,
 * removes the wrong one. `||` is the correct reading — a doc carrying `fileType: ''` should fall
 * back to 'pdf', not produce `date..` — so that is the one this keeps.
 *
 * @param {string} collectionName - 'huddles' | 'circulars' | 'newsletters'
 * @param {string} dateId         - the doc id, "YYYY-MM-DD"
 * @param {string} [fileType]     - the legacy doc's stored fileType, if any
 * @returns {string}
 */
export function legacyDocPath(collectionName, dateId, fileType) {
    return `${collectionName}/${dateId}.${fileType || 'pdf'}`;
}

/**
 * The VERSIONED Storage object path for an upload — `{collection}/{date}-{uploadId}.{ext}`.
 * The suffix is what keeps the OLD file alive until Firestore commits (a re-upload, including a
 * PDF↔DOCX swap, never orphans the previous object mid-commit; v13.99).
 *
 * Two properties callers rely on, both pinned by tests:
 *  · it starts with `{collection}/{date}-` — the server-side huddle prune (pruneOldHuddles in
 *    functions/huddle-retention.js) deletes a date's objects only under exactly that prefix, so a
 *    versioned path that drifted out from under the prefix would never be reclaimed;
 *  · the uploadId is generated at the CALL site (`Date.now`+`Math.random` — impure), never here,
 *    so this stays a pure function of its inputs.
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
 * The upload Content-Type for a detected fileType. Set EXPLICITLY on every upload — Android
 * sometimes reports a .docx (a ZIP archive) as application/zip or application/octet-stream,
 * which trips the Storage content-type rule. (The same map exists server-side in
 * functions/huddle-ingest.js's ingestHuddle — CommonJS, so it cannot import this module; the
 * normaliseSurname boundary, same trade.)
 * @param {'pdf'|'docx'} fileType
 * @returns {string}
 */
export function uploadMimeType(fileType) {
    return fileType === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf';
}

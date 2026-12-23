// @ts-check
/**
 * huddle.js — the Daily Huddle's manual upload.
 *
 * Owns: daily Huddle manual upload (Operations, admin only), including the browser's own DOCX→HTML conversion
 * of a manually uploaded Word Huddle.
 * Does NOT own: Huddle ingest Cloud Function (functions/huddle-ingest.js), Firestore huddles collection
 * writes (uploadHuddle, via firebase-client.js), roster data (roster-data.js), the Huddle card's collapse
 * toggle (operations-app.js), or the Settings Notifications card (notif-card.js, so Settings loads none of
 * this upload code).
 * Edit here for: the Huddle file upload form.
 *
 * The card is in operations.html's markup and the page is admin-only (it guards itself), so this wires it
 * unconditionally.
 */

import { uploadHuddle, getLatestHuddle, getHuddleFiledOn } from './firebase-client.js';
import { initDocUploadCard, isDocxFile } from './doc-upload.js';
import { noteUploaded, huddleForDate, huddleReplaceQuestion } from './doc-dates.js';

/** Inline-HTML cap for a converted DOCX — the SAME number, and the same `<=` boundary, as
 *  `MAX_HUDDLE_HTML_CHARS` in functions/index.js (upload-cap-parity.test.mjs pins both). */
const MAX_HUDDLE_HTML_CHARS = 200_000;

/** The largest Word file converted here — the SAME number as `MAX_DOCX_CONVERT_BYTES` in
 *  functions/huddle-ingest.js (upload-cap-parity.test.mjs pins both). Mammoth inlines every picture as base64, so a
 *  larger file's HTML would be thrown away over MAX_HUDDLE_HTML_CHARS anyway, after a conversion that can cost a phone
 *  hundreds of megabytes. Above it the file is uploaded to be opened as a file, as a PDF is. */
const MAX_DOCX_CONVERT_BYTES = 2 * 1024 * 1024;

/** How long the converter may take to arrive (about 600 KB) before the file goes up without a preview. */
const MAMMOTH_WAIT_MS = 30_000;

/**
 * Load the Mammoth DOCX→HTML converter from CDN once (SRI-pinned; the hash is patched by
 * generate-sri.mjs — do not edit by hand). Resolves when window.mammoth is available.
 * @returns {Promise<void>}
 */
function _loadMammoth() {
    return new Promise((resolve, reject) => {
        if (/** @type {any} */ (window).mammoth) { resolve(); return; }
        const sc = document.createElement('script');
        sc.src         = 'https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js';
        sc.crossOrigin = 'anonymous';
        sc.integrity   = 'sha384-bQoq4ieEm8Csj50AInBmWbAeEP4t5EXnDZS9LUXf3XyBh09kWLkOpaMb7BxarpIL';
        // A connection that stalls fires neither: the upload then waited on "Converting…" with nothing to end it.
        const gaveUp = setTimeout(() => reject(new Error('load')), MAMMOTH_WAIT_MS);
        sc.onload      = () => { clearTimeout(gaveUp); resolve(); };
        sc.onerror     = () => { clearTimeout(gaveUp); reject(new Error('load')); };
        document.head.appendChild(sc);
    });
}

/**
 * doc-upload transform for the Huddle: a PDF passes straight through (htmlContent = null); a DOCX is
 * converted to inline HTML via Mammoth, capped at 200 KB (as functions/index.js is, so inline behaviour is
 * identical by either route in). A Word file over MAX_DOCX_CONVERT_BYTES is not converted, as on the server:
 * it goes up to be opened as a file. A CDN failure is NON-fatal (the .docx goes up download-only, like a
 * PDF); only a genuine parse failure aborts. Returns { extraArgs: [htmlContent] } (the 4th arg to
 * uploadHuddle) or { abortMsg }.
 * @param {File} file
 * @param {{ setBtnText: (t: string) => void }} ctx
 * @returns {Promise<{ extraArgs?: any[], abortMsg?: string }>}
 */
async function _convertHuddleDocx(file, { setBtnText }) {
    if (!isDocxFile(file)) return { extraArgs: [null] }; // PDF → no inline HTML
    if (file.size > MAX_DOCX_CONVERT_BYTES) return { extraArgs: [null] };   // too large to keep inline: a file, as a PDF
    setBtnText('Converting…');
    let htmlContent = null;
    try {
        await _loadMammoth();
        const arrayBuffer = await file.arrayBuffer();
        // @ts-ignore — mammoth is loaded onto window by _loadMammoth
        const result = await mammoth.convertToHtml({ arrayBuffer });
        const html = result.value || null;
        htmlContent = html && html.length <= MAX_HUDDLE_HTML_CHARS ? html : null;
    } catch (convErr) {
        console.error('[Huddle] DOCX conversion failed:', convErr);
        if ((/** @type {any} */ (convErr)).message === 'load') {
            // Converter CDN unreachable — the .docx is fine; upload download-only (the PDF path).
            console.warn('[Huddle] Word converter unavailable — uploading DOCX without inline preview.');
            // htmlContent stays null → the viewer falls back to its "Open Huddle" download (the PDF path).
        } else {
            return { abortMsg: 'Couldn’t read the Word file — make sure it is a valid .docx' };
        }
    }
    return { extraArgs: [htmlContent] };
}

/**
 * Wires the Huddle upload card; its collapse toggle is operations-app.js's, wired with the page's other cards.
 * @param {{ currentUser: string|null, afterUpload?: () => void,
 *   askToConfirm: (q: { title: string, message: string, confirmLabel: string, cancelLabel: string }) => Promise<any> }} cfg
 *   the signed-in admin, recorded with each upload; `afterUpload` once the upload has landed and its date is kept;
 *   `askToConfirm` is overlay.js's `confirmDialog` — passed in, as Operations' other cards take it, because overlay.js
 *   touches `window` as it loads
 */
export function initHuddleUpload({ currentUser, afterUpload = () => {}, askToConfirm }) {
    // Shared upload skeleton (doc-upload.js) with the Huddle's differences: caps the date at TOMORROW (Huddle is sent the evening before — see notifications.md; the cap
    // still blocks a far-future typo shadowing the latest-Huddle query), converts DOCX via the
    // transform above, and passes htmlContent as uploadHuddle's 4th arg.
    initDocUploadCard({
        dateId: 'huddleDate', fileId: 'huddleFileInput', fileLabelId: 'huddleFileName',
        uploadBtnId: 'huddleUploadBtn', feedbackId: 'huddleFeedback',
        uploadFn: uploadHuddle, currentUser,
        successMsg: date => `Huddle uploaded for ${date} — staff can open it from ☰ → Daily Huddle`,
        btnLabel: 'Upload Huddle', logPrefix: 'Huddle',
        // This device's latest Huddle at once (doc-dates.js), then the page's row says so (operations-status-chips.js).
        onUploaded: iso => { noteUploaded('huddle', iso); afterUpload(); },
        whereToCheck: '☰ → Daily Huddle',
        // A later Huddle already filed — tomorrow's, sent the evening before — hides this one from staff. The receipt names
        // it by the day it is FOR (doc-dates.js `huddleForDate`), as every other reader of the latest Huddle's date does:
        // the flow's evening Huddle, filed under today, is tomorrow's (docs-notifs-16).
        noun: 'Huddle',
        newest: async () => {
            const latest = await getLatestHuddle();
            return latest && { date: latest.date, dayFor: huddleForDate(latest.date, latest.uploadedAt, latest.uploadedBy) };
        },
        // A Huddle already filed for the date chosen — the flow's, very often — is replaced only once the admin says so
        // (doc-dates.js → "A HAND UPLOAD ASKS BEFORE IT REPLACES A HUDDLE ALREADY FILED").
        replacing: {
            filedOn: getHuddleFiledOn,
            question: (filed, date) => huddleReplaceQuestion(filed, date, currentUser),
            ask: askToConfirm,
        },
        maxDateOffsetDays: 1,
        transform: _convertHuddleDocx,
    });
}

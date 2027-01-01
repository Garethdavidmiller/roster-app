// @ts-check
/**
 * huddle.js — the Daily Huddle's manual upload (Operations, admin only), including the browser's own DOCX→HTML
 * conversion of a Word Huddle.
 *
 * Does NOT own: the ingest Cloud Function (functions/huddle-ingest.js), the Firestore write (`uploadHuddle`,
 * firebase-client.js), or the card's collapse toggle (operations-app.js).
 */

import { uploadHuddle, getLatestHuddle, getHuddleFiledOn } from './firebase-client.js';
import { initDocUploadCard } from './doc-upload.js';
import { isDocxUpload } from './storage-utils.js';
import { noteUploaded, recordDocDate, huddleForDate, huddleReplaceQuestion } from './doc-dates.js';

/** Inline-HTML cap for a converted DOCX — the SAME number, and the same `<=` boundary, as
 *  `MAX_HUDDLE_HTML_CHARS` in functions/index.js (upload-cap-parity.test.mjs pins both). */
const MAX_HUDDLE_HTML_CHARS = 200_000;

/** The largest Word file converted here — the SAME number as `MAX_DOCX_CONVERT_BYTES` in functions/huddle-ingest.js
 *  (upload-cap-parity.test.mjs pins both). Mammoth inlines every picture as base64, so a larger file's HTML would be
 *  over the cap anyway, after a conversion that can cost a phone hundreds of megabytes. It is uploaded to open as a
 *  file. */
const MAX_DOCX_CONVERT_BYTES = 2 * 1024 * 1024;

/** How long the converter may take to arrive (about 600 KB) before the file goes up without a preview. */
const MAMMOTH_WAIT_MS = 30_000;

/**
 * Load the Mammoth DOCX→HTML converter from CDN once (SRI-pinned; generate-sri.mjs writes the hash; never by hand).
 * @returns {Promise<void>}
 */
function _loadMammoth() {
    return new Promise((resolve, reject) => {
        if (/** @type {any} */ (window).mammoth) { resolve(); return; }
        const sc = document.createElement('script');
        sc.src         = 'https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js';
        sc.crossOrigin = 'anonymous';
        sc.integrity   = 'sha384-bQoq4ieEm8Csj50AInBmWbAeEP4t5EXnDZS9LUXf3XyBh09kWLkOpaMb7BxarpIL';
        // A connection that stalls fires neither, and the upload would wait on "Converting…" for good.
        const gaveUp = setTimeout(() => reject(new Error('load')), MAMMOTH_WAIT_MS);
        sc.onload      = () => { clearTimeout(gaveUp); resolve(); };
        sc.onerror     = () => { clearTimeout(gaveUp); reject(new Error('load')); };
        document.head.appendChild(sc);
    });
}

/**
 * doc-upload transform for the Huddle: a PDF, or a Word file too large to convert, passes straight through; a DOCX is
 * converted to inline HTML, capped as on the server. A CDN failure is NON-fatal (the .docx goes up download-only, like
 * a PDF); only a genuine parse failure aborts. `extraArgs` is uploadHuddle's 4th argument.
 * @param {File} file
 * @param {{ setBtnText: (t: string) => void }} ctx
 * @returns {Promise<{ extraArgs?: any[], abortMsg?: string }>}
 */
async function _convertHuddleDocx(file, { setBtnText }) {
    if (!isDocxUpload(file)) return { extraArgs: [null] }; // PDF → no inline HTML
    if (file.size > MAX_DOCX_CONVERT_BYTES) return { extraArgs: [null] };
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
            // The .docx is fine: htmlContent stays null and the viewer offers "Open Huddle", as for a PDF.
            console.warn('[Huddle] Word converter unavailable — uploading DOCX without inline preview.');
        } else {
            return { abortMsg: 'Couldn’t read the Word file — make sure it is a valid .docx' };
        }
    }
    return { extraArgs: [htmlContent] };
}

/**
 * Wires the Huddle upload card.
 * @param {{ currentUser: string|null, afterUpload?: () => void,
 *   askToConfirm: (q: { title: string, message: string, confirmLabel: string, cancelLabel: string }) => Promise<any> }} cfg
 *   the signed-in admin, recorded with each upload; `afterUpload` once the upload has landed and its date is kept;
 *   `askToConfirm` is overlay.js's `confirmDialog`, passed in because overlay.js touches `window` as it loads
 */
export function initHuddleUpload({ currentUser, afterUpload = () => {}, askToConfirm }) {
    // The date is capped at TOMORROW: the Huddle is sent the evening before (see notifications.md), and a far-future
    // typo would shadow the latest-Huddle query.
    initDocUploadCard({
        dateId: 'huddleDate', fileId: 'huddleFileInput', fileLabelId: 'huddleFileName',
        uploadBtnId: 'huddleUploadBtn', feedbackId: 'huddleFeedback',
        uploadFn: uploadHuddle, currentUser,
        successMsg: date => `Huddle uploaded for ${date} — staff can open it from ☰ →\u00a0Daily Huddle`,
        btnLabel: 'Upload Huddle', logPrefix: 'Huddle',
        // This device's latest Huddle at once (doc-dates.js), then the page's row (operations-status-chips.js).
        // The newest read, its day stands even where this device knew a later one: that was the evening Huddle this upload has just replaced.
        onUploaded: (iso, sure) => { (sure ? recordDocDate : noteUploaded)('huddle', iso); afterUpload(); },
        whereToCheck: '☰ →\u00a0Daily Huddle',
        // A later Huddle already filed (tomorrow's, sent the evening before) hides this one from staff. The receipt
        // names it by the day it is FOR (`huddleForDate`), as every reader does: the flow's evening Huddle, filed
        // today, is tomorrow's.
        noun: 'Huddle',
        newest: async () => {
            const latest = await getLatestHuddle();
            return latest && { date: latest.date, dayFor: huddleForDate(latest.date, latest.uploadedAt, latest.uploadedBy) };
        },
        // A Huddle already filed for the date chosen is replaced only once the admin says so (doc-dates.js → "A HAND
        // UPLOAD ASKS BEFORE IT REPLACES A HUDDLE ALREADY FILED").
        replacing: {
            filedOn: getHuddleFiledOn,
            question: (filed, date) => huddleReplaceQuestion(filed, date, currentUser),
            ask: askToConfirm,
        },
        maxDateOffsetDays: 1,
        transform: _convertHuddleDocx,
    });
}

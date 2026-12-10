// @ts-check
/**
 * operations-doc-uploads.js — the Weekly Retail Circular and Marylebone Newsletter upload cards on
 * operations.html: what each card is configured with. The mechanics — the picker, the checks, the
 * upload, the one-at-a-time lock and every outcome's words — are doc-upload.js's.
 * Each takes a PDF or a Word file, the engine's default.
 */
import { uploadCircular, uploadNewsletter, getLatestCircular, getLatestNewsletter } from './firebase-client.js';
import { initDocUploadCard } from './doc-upload.js';
import { NEWSLETTER_CARD } from './operations-tips.js';
import { noteNewsletterUploaded } from './newsletter-recency.js';
import { noteCircularUploaded } from './doc-dates.js';

/**
 * Wire both cards.
 * @param {{ currentUser: string|null, afterUpload?: (kind: 'circular'|'newsletter') => void }} opts the signed-in admin,
 *   recorded with each upload; `afterUpload` once an upload has landed and its date is kept (operations-status-chips.js)
 */
export function initDocumentUploadCards({ currentUser, afterUpload = () => {} }) {
    initDocUploadCard({
        dateId: 'circularDate', fileId: 'circularFileInput',
        fileLabelId: 'circularFileName', uploadBtnId: 'circularUploadBtn',
        feedbackId: 'circularFeedback', uploadFn: uploadCircular, currentUser,
        successMsg: date => `Circular uploaded for ${date} — staff can open it from ☰ → Weekly Retail Circular`,
        btnLabel: 'Upload Circular', logPrefix: 'Circular', onUploaded: iso => { noteCircularUploaded(iso); afterUpload('circular'); },   // this device's ☰ date at once
        whereToCheck: '☰ → Weekly Retail Circular',
        noun: 'Circular', newest: getLatestCircular,   // a newer one filed hides this one — its receipt says so
    });
    initDocUploadCard({
        dateId: 'newsletterDate', fileId: 'newsletterFileInput',
        fileLabelId: 'newsletterFileName', uploadBtnId: 'newsletterUploadBtn',
        feedbackId: 'newsletterFeedback', uploadFn: uploadNewsletter, currentUser,
        // The date arrives in words ("6 November 2026"): formatted again here, it read "uploaded for —".
        successMsg: (date, iso) => `Newsletter uploaded for ${date} — ${NEWSLETTER_CARD.told(iso)}`,
        btnLabel: 'Upload Newsletter', logPrefix: 'Newsletter', onUploaded: iso => { noteNewsletterUploaded(iso); afterUpload('newsletter'); },   // this device's ☰ button at once
        whereToCheck: NEWSLETTER_CARD.whereToCheck,   // where a sign-out mid-upload is told to look
        noun: 'Newsletter', newest: getLatestNewsletter,
    });
}

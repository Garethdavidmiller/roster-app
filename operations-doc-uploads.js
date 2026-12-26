// @ts-check
/**
 * operations-doc-uploads.js — what the Weekly Retail Circular and Marylebone Newsletter upload cards on
 * operations.html are configured with. The mechanics are doc-upload.js's.
 */
import { uploadCircular, uploadNewsletter, getLatestCircular, getLatestNewsletter } from './firebase-client.js';
import { initDocUploadCard } from './doc-upload.js';
import { NEWSLETTER_CARD } from './operations-tips.js';
import { noteUploaded } from './doc-dates.js';

/**
 * Wire both cards.
 * @param {{ currentUser: string|null, afterUpload?: (kind: 'circular'|'newsletter') => void }} opts
 *   `afterUpload`: once an upload has landed and its date is kept (operations-status-chips.js)
 */
export function initDocumentUploadCards({ currentUser, afterUpload = () => {} }) {
    initDocUploadCard({
        dateId: 'circularDate', fileId: 'circularFileInput',
        fileLabelId: 'circularFileName', uploadBtnId: 'circularUploadBtn',
        feedbackId: 'circularFeedback', uploadFn: uploadCircular, currentUser,
        successMsg: date => `Circular uploaded for ${date} — staff can open it from ☰ →\u00a0Weekly Retail Circular`,
        btnLabel: 'Upload Circular', logPrefix: 'Circular', onUploaded: iso => { noteUploaded('circular', iso); afterUpload('circular'); },   // this device's ☰ date at once
        whereToCheck: '☰ →\u00a0Weekly Retail Circular',
        noun: 'Circular', newest: getLatestCircular,   // a newer one filed hides this one: its receipt says so
    });
    initDocUploadCard({
        dateId: 'newsletterDate', fileId: 'newsletterFileInput',
        fileLabelId: 'newsletterFileName', uploadBtnId: 'newsletterUploadBtn',
        feedbackId: 'newsletterFeedback', uploadFn: uploadNewsletter, currentUser,
        // The date arrives in words: formatted again here, it would read "uploaded for —".
        successMsg: (date, iso) => `Newsletter uploaded for ${date} — ${NEWSLETTER_CARD.told(iso)}`,
        btnLabel: 'Upload Newsletter', logPrefix: 'Newsletter', onUploaded: iso => { noteUploaded('newsletter', iso); afterUpload('newsletter'); },   // this device's ☰ button at once
        whereToCheck: NEWSLETTER_CARD.whereToCheck,
        noun: 'Newsletter', newest: getLatestNewsletter,
    });
}

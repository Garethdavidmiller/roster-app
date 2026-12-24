// @ts-check
/**
 * doc-upload.js — the Operations document upload cards (Weekly Retail Circular, Marylebone Newsletter, Daily Huddle).
 *
 * Owns: pick → validate (type + size cap) → optional transform → upload → feedback, and the today/tomorrow date cap.
 * Does NOT own: the Firestore/Storage upload itself (firebase-client.js), nor a card's transform (the Huddle's
 * DOCX→HTML stays in huddle.js, where its CDN SRI hash is patched). Per-card differences are config.
 *
 * ── ONE UPLOAD AT A TIME, PER CARD ──
 * From Upload to its answer the card is SHUT: the picker is disabled, a pick that reaches the handler anyway changes
 * nothing, and a second press is ignored. Two uploads for one date would both report success, whichever COMMITS last
 * going live and the other orphaned in Storage, and the first to finish would clear `docUploadInFlight` — Operations'
 * sign that a reload must wait — while the second still runs.
 *
 * ── A CARD MAY ASK BEFORE IT REPLACES ──
 * An upload for a date already filed REPLACES that document. A card with `replacing` (the Huddle's — the flow files
 * documents nobody on the page put there) reads the date first and asks; Cancel sends nothing. The read is advisory:
 * one that fails or is slow goes on without asking.
 *
 * ── THE UPLOAD IS A WRITE LIKE ANY OTHER (AUTH_AND_SESSIONS 22) ──
 * It goes through `runGatedWrite` (claim-retry.js): refused while an earlier write on this page is unconfirmed, and
 * counted as one itself when it ends with the account gone. `unconfirmedWriteLine` words both.
 */

import { formatDayMonthYear, londonDate, formatISO, parseISODate } from './date-format.js';
import { sessionReady } from './session.js';
import { runGatedWrite, unconfirmedWriteLine } from './claim-retry.js';

/**
 * THE document upload cap, in MB — edit it here only. `npm run generate:copies` writes it into storage.rules and
 * functions/index.js (`MAX_FILE_BYTES`), so all three refuse at one size.
 */
export const MAX_UPLOAD_MB = 20;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/** The cards with an upload between Upload and its answer, by their button. */
const _cardsUploading = new Set();

/**
 * Is any card between Upload and its answer? Operations holds an update's reload while it is (`_opsBusy`).
 * @returns {boolean}
 */
export const docUploadInFlight = () => _cardsUploading.size > 0;

/** How long a card waits for an advisory read before it goes on without the answer. */
const NEWEST_WAIT_MS = 3000;

/** `p`'s answer, or null after `NEWEST_WAIT_MS`. @template T @param {Promise<T>} p @returns {Promise<T|null>} */
async function _within(p) {
  /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
  try {
    return await Promise.race([p, new Promise(r => { timer = setTimeout(() => r(null), NEWEST_WAIT_MS); })]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The receipt for an upload a NEWER document hides. Staff are only ever shown the newest of each kind, so a
 * back-dated upload's receipt must not say they will see it.
 * @param {string} noun 'Huddle' | 'Circular' | 'Newsletter' @param {string} date
 * @param {string} newest  both dates as app copy spells them
 * @returns {string}
 */
function hiddenByNewerLine(noun, date, newest) {
  return `${noun} uploaded for ${date} — but staff are shown the newest one, dated ${newest}, so they won’t see this one.`;
}

/**
 * A document of this kind filed NEWER than `date`, or null when there is none or no answer in time. Judged by the
 * date it is FILED under, the order staff are shown documents in; the same day is not newer, because that upload
 * replaces it. The answer is the day it is FOR (`dayFor`) where a kind has one: the flow's evening Huddle, filed
 * under today, is tomorrow's.
 * @param {string} date  'YYYY-MM-DD', just uploaded
 * @param {Promise<any>|null} newestP  `cfg.newest`'s answer, or null when the card asks nothing
 * @returns {Promise<string|null>} 'YYYY-MM-DD'
 */
async function _newerThan(date, newestP) {
  if (!newestP) return null;
  const newest = await _within(newestP);
  const d = newest?.date;
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= date) return null;
  return newest.dayFor ?? d;
}

/** @param {File} f */
export function isPdfFile(f) {
  return f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
}

/** Matches by extension too: Android often reports a .docx as application/zip or octet-stream. @param {File} f */
export function isDocxFile(f) {
  return f.name.toLowerCase().endsWith('.docx')
    || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
}

/**
 * How a card asks before it replaces what is filed for its date (`_mayReplace`).
 * @typedef {{
 *   filedOn: (date: string) => Promise<any>,
 *   question: (filed: any, date: string) => ({ title: string, message: string }|null),
 *   ask: (q: { title: string, message: string, confirmLabel: string, cancelLabel: string }) => Promise<any>,
 * }} ReplaceCheck
 *   `filedOn` — the document filed for that date, or null; `question` — what to ask about it, null when nothing;
 *   `ask` — overlay.js `confirmDialog`: true replaces
 */

/**
 * Wire one Operations upload card.
 * @param {{
 *   dateId: string, fileId: string, fileLabelId: string, uploadBtnId: string, feedbackId: string,
 *   uploadFn: (date: string, file: File, user: string, ...extra: any[]) => Promise<any>,
 *   currentUser: string|null,
 *   successMsg: (date: string, iso: string) => string,  // the date as app copy spells it, then the ISO one
 *   btnLabel: string,
 *   logPrefix: string,
 *   maxDateOffsetDays?: number,               // date cap = today + this (default 0). Huddle: 1
 *   isAccepted?: (f: File) => boolean,        // default: a PDF or a Word (.docx) file
 *   rejectTypeMsg?: string,
 *   sigMismatchMsg?: string,                  // shown on a SIGNATURE_MISMATCH upload error
 *   whereToCheck?: string|((iso: string) => string),  // where to look after a sign-out mid-upload
 *   onUploaded?: (iso: string) => void,       // after the upload: the newest date of its kind the page now knows
 *   transform?: (file: File, ctx: { setBtnText: (t: string) => void })
 *               => Promise<{ extraArgs?: any[], abortMsg?: string }>,  // e.g. DOCX→HTML → [htmlContent]
 *   noun?: string,                            // the kind, as the receipt names it ('Circular') — with `newest`
 *   newest?: () => Promise<{ date?: string, dayFor?: string|null }|null>,  // the newest of this kind by filed date
 *   replacing?: ReplaceCheck,                 // ask before replacing a document already filed for the chosen date
 * }} cfg
 */
export function initDocUploadCard(cfg) {
  const dateInput = /** @type {HTMLInputElement} */ (document.getElementById(cfg.dateId));
  const fileInput = /** @type {HTMLInputElement} */ (document.getElementById(cfg.fileId));
  const fileLabel = document.getElementById(cfg.fileLabelId);
  const uploadBtn = /** @type {HTMLButtonElement} */ (document.getElementById(cfg.uploadBtnId));
  const feedback  = document.getElementById(cfg.feedbackId);
  if (!dateInput || !fileInput || !uploadBtn || !feedback || !fileLabel) return;

  const isAccepted   = cfg.isAccepted    || (f => isPdfFile(f) || isDocxFile(f));
  const rejectTypeMsg = cfg.rejectTypeMsg || 'Please choose a PDF or Word (.docx) file';
  const sigMismatchMsg = cfg.sigMismatchMsg
    || 'That file isn’t a valid PDF or Word document — please choose the original file';

  // Default and max are recomputed on every submit, NOT frozen at page-init. A tab left open overnight would
  // otherwise upload an untouched date under YESTERDAY, OVERWRITING that day's document, or refuse a correctly typed
  // today. "Touched" is a listener, not a value comparison, which would misread somebody who re-picked the same date.
  let _dateTouched = false;
  ['input', 'change'].forEach(ev => dateInput.addEventListener(ev, () => { _dateTouched = true; }));
  // LONDON's day, not the device's: a laptop on UTC between midnight and 01:00 in summer would read yesterday.
  function _refreshDateBounds() {
    const _today = londonDate(Date.now());
    const _maxDate = new Date(_today);
    _maxDate.setDate(_maxDate.getDate() + (cfg.maxDateOffsetDays || 0));
    dateInput.max = formatISO(_maxDate);
    if (!_dateTouched) {
      const today = formatISO(_today);
      if (dateInput.value !== today) {
        dateInput.value = today;
        // Tells date-picker.js to refresh its label. Not a 'change': that would flip _dateTouched, and this is no
        // user edit.
        dateInput.dispatchEvent(new CustomEvent('date-refreshed'));
      }
    }
  }
  _refreshDateBounds();
  // The picker reads `max` as it OPENS, so refresh then too, or a tab open past midnight greys out the real today.
  dateInput.addEventListener('date-picker-opening', () => _refreshDateBounds());

  function _reject(/** @type {string} */ msg) {
    /** @type {HTMLElement} */ (fileLabel).classList.remove('visible');
    uploadBtn.disabled = true;
    /** @type {HTMLElement} */ (feedback).textContent = msg;
    /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
    fileInput.value = '';
  }

  // True from Upload to its answer, the transform included.
  let _uploading = false;
  /** Shut the card, or open it again once the upload has its answer. @param {boolean} on */
  function _setUploading(on) {
    _uploading = on;
    fileInput.disabled = on;
    if (on) _cardsUploading.add(uploadBtn);
    else _cardsUploading.delete(uploadBtn);
  }

  /**
   * May this upload replace what is filed for `date`? Only the admin's Cancel stops it: the READ is advisory.
   * @param {string} date @returns {Promise<boolean>}
   */
  async function _mayReplace(date) {
    const r = cfg.replacing;
    if (!r) return true;
    uploadBtn.textContent = 'Checking…';
    let filed = null;
    try {
      await sessionReady;
      filed = await _within(r.filedOn(date));
    } catch (err) {
      console.warn(`[${cfg.logPrefix}] could not read what is filed for ${date}; uploading without asking`, /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? err);
    }
    const q = filed ? r.question(filed, date) : null;
    if (!q) return true;
    // A dialog that fails to answer is not a yes.
    return (await r.ask({ ...q, confirmLabel: 'Replace it', cancelLabel: 'Cancel' }).catch(() => false)) === true;
  }

  fileInput.addEventListener('change', () => {
    // The picker is disabled, but if a pick reaches us anyway Upload must not come back for a second file.
    if (_uploading) return;
    const file = (fileInput.files || [])[0];
    /** @type {HTMLElement} */ (feedback).textContent = '';
    /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback';
    if (!file) {
      /** @type {HTMLElement} */ (fileLabel).classList.remove('visible');
      uploadBtn.disabled = true;
      return;
    }
    if (!isAccepted(file))            { _reject(rejectTypeMsg); return; }
    if (file.size > MAX_UPLOAD_BYTES) { _reject(`File too large — maximum ${MAX_UPLOAD_MB} MB`); return; }
    /** @type {HTMLElement} */ (fileLabel).textContent = file.name;
    /** @type {HTMLElement} */ (fileLabel).classList.add('visible');
    uploadBtn.disabled = false;
  });

  uploadBtn.addEventListener('click', async () => {
    if (_uploading) return;   // the header says why
    _refreshDateBounds();   // a tab left open overnight
    const date = dateInput.value;
    const file = (fileInput.files || [])[0];
    if (!date || !file) return;
    // Backstop, should anything set the value another way than the picker. A far-future date would SHADOW the current
    // document for every member until deleted, because the latest-document queries order by date desc.
    if (dateInput.max && date > dateInput.max) {
      /** @type {HTMLElement} */ (feedback).textContent = cfg.maxDateOffsetDays === 1
        ? 'That date is too far ahead — choose today or tomorrow.'
        : cfg.maxDateOffsetDays ? 'That date is too far ahead — choose an earlier date.'
        : 'That date is in the future — choose today or an earlier date.';
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
      return;
    }
    uploadBtn.disabled = true;
    _setUploading(true);
    if (!(await _mayReplace(date))) {
      // The file stays picked, so choosing another date and pressing Upload is one step.
      /** @type {HTMLElement} */ (feedback).textContent =
        `Not uploaded — the ${cfg.noun || 'document'} already filed for ${formatDayMonthYear(parseISODate(date))} is unchanged.`;
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback';
      uploadBtn.disabled = false;
      uploadBtn.textContent = cfg.btnLabel;
      _setUploading(false);
      return;
    }
    // Is a NEWER one already filed? Asked beside the upload, so the receipt need not wait for it.
    const newestP = cfg.newest ? sessionReady.then(() => cfg.newest?.()).catch(() => null) : null;
    /** @type {HTMLElement} */ (feedback).textContent = '';
    /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback';

    let extraArgs = [];
    if (cfg.transform) {
      let r;
      try {
        r = await cfg.transform(file, { setBtnText: t => { uploadBtn.textContent = t; } });
      } catch (err) {
        // A transform that REJECTS, rather than returning {abortMsg}, must not strand the button on "Converting…".
        console.error(`[${cfg.logPrefix}] Transform failed:`, err);
        /** @type {HTMLElement} */ (feedback).textContent = 'Upload failed — please try again';
        /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
        uploadBtn.disabled = false;
        uploadBtn.textContent = cfg.btnLabel;
        _setUploading(false);
        return;
      }
      if (r.abortMsg) {
        /** @type {HTMLElement} */ (feedback).textContent = r.abortMsg;
        /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
        uploadBtn.disabled = false;
        uploadBtn.textContent = cfg.btnLabel;
        _setUploading(false);
        return;
      }
      extraArgs = r.extraArgs || [];
    }

    uploadBtn.textContent = 'Uploading…';
    try {
      // sessionReady: auth.currentUser may still be null when the page opens, and a fast click would be refused.
      await sessionReady;
      await runGatedWrite(() => cfg.uploadFn(date, file, cfg.currentUser || '', ...extraArgs));
      const shown = formatDayMonthYear(parseISODate(date));
      const newer = await _newerThan(date, newestP);
      /** @type {HTMLElement} */ (feedback).textContent = newer && cfg.noun
        ? hiddenByNewerLine(cfg.noun, shown, formatDayMonthYear(parseISODate(newer)))
        : cfg.successMsg(shown, date);
      // THE NEWEST THE PAGE NOW KNOWS, not merely what was filed: a back-dated upload must not hand the Newsletter's
      // ☰ button its own old date, which would hide it.
      cfg.onUploaded?.(newer ?? date);
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--ok';
      fileInput.value = '';
      /** @type {HTMLElement} */ (fileLabel).textContent = '';
      /** @type {HTMLElement} */ (fileLabel).classList.remove('visible');
    } catch (err) {
      console.error(`[${cfg.logPrefix}] Upload failed:`, err);
      // "Try again" is wrong for a SUPERSEDED upload (somebody else saved this date meanwhile; the admin must choose)
      // and for an UNCONFIRMED one (it may have landed: look first). An account gone mid-upload, or an earlier
      // unconfirmed write, comes FIRST in the app's own sentence — it is answered by signing in, never by the
      // "connection dropped" line.
      const _e = /** @type {any} */ (err);
      /** @type {HTMLElement} */ (feedback).textContent =
        unconfirmedWriteLine(_e, 'this upload', (typeof cfg.whereToCheck === 'function' ? cfg.whereToCheck(date) : cfg.whereToCheck) || 'whether it saved')
        ?? (_e?.code === 'upload/superseded'
          ? 'Someone else saved a newer file for this date. Reload to see it, then upload again only if yours should replace it.'
          : _e?.code === 'upload/unconfirmed'
            ? 'Couldn’t confirm it was saved — the connection dropped. Reload to see whether it’s there, and upload again if it isn’t.'
            : _e?.message === 'SIGNATURE_MISMATCH' ? sigMismatchMsg : 'Upload failed — please try again');
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
      uploadBtn.disabled = false;
    } finally {
      uploadBtn.textContent = cfg.btnLabel;
      _setUploading(false);
    }
  });
}

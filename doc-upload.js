// @ts-check
/**
 * doc-upload.js — shared admin upload-card wiring for the Operations document uploads
 * (Weekly Retail Circular, Marylebone Newsletter, Daily Huddle).
 *
 * Owns: the file-picker → validate (type + 20 MB cap) → optional pre-upload transform → upload →
 *   feedback skeleton, plus the today/tomorrow date cap. This was copy-pasted three times (the
 *   Circular/Newsletter pair in operations-app.js and the Huddle in huddle.js) before v16.07.
 * Does NOT own: the Firestore/Storage upload itself (firebase-client.js uploadCircular/
 *   uploadNewsletter/uploadHuddle), nor any card-specific transform (e.g. the Huddle's Mammoth
 *   DOCX→HTML conversion — that stays in huddle.js, where its CDN SRI hash is patched).
 *
 * Per-card differences are passed as config: accepted file types, an optional async `transform`
 * that yields extra args for the upload fn (the Huddle passes its htmlContent), the date offset
 * (Huddle caps at tomorrow — sent the evening before), the upload fn, and the copy.
 *
 * ── ONE UPLOAD AT A TIME, PER CARD (whole-app review, 10 Nov 2026) ─────────────────────────────
 *
 * From Upload to its answer the card is SHUT: the file picker is disabled, a pick that reaches the
 * handler anyway changes nothing, and a second press is ignored. It used to re-open on any new pick
 * — the file handler enabled Upload whatever was in flight — so an admin who noticed the wrong
 * Circular and picked the right one could press again, and two uploads for one date ran side by
 * side. Both reported success; whichever COMMITTED last became the live document, which was the
 * wrong file as often as not, and the other sat in Storage unreferenced. The first to finish also
 * dropped `data-uploading`, Operations' sign that a reload must wait, while the second still ran.
 *
 * ── THE UPLOAD IS A WRITE LIKE ANY OTHER (AUTH_AND_SESSIONS 22) ────────────────────────────────
 *
 * It goes through `runGatedWrite` (claim-retry.js): refused while an earlier write on this page is
 * unconfirmed, and counted as one itself when it ends with the account gone — which is what keeps
 * Operations' busy check holding an update once this card's button has come back. Its outcomes are
 * worded by `unconfirmedWriteLine`, the app's one sentence for each.
 */

import { formatISO, parseISODate } from './roster-data.js';
import { formatDayMonthYear } from './date-format.js';
import { sessionReady } from './session.js';
import { runGatedWrite, unconfirmedWriteLine } from './claim-retry.js';

/** 20 MB — matches functions/index.js MAX_FILE_BYTES and storage.rules request.resource.size, kept in
 *  step by upload-cap-parity.test.mjs, whose header says why a client cap above the rules' costs most. */
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** How long a receipt waits, after its upload, for the read that says whether a newer document hides it. */
const NEWEST_WAIT_MS = 3000;

/**
 * The receipt for an upload a NEWER document of its kind hides. Staff are only ever shown the newest of
 * each kind — every viewer reads the latest `date`, and the server announces nothing older — so a
 * back-dated upload is filed and never offered; its receipt said staff would see it (whole-app check,
 * 17 Nov 2026). @param {string} noun 'Huddle' | 'Circular' | 'Newsletter' @param {string} date
 * @param {string} newest  both dates as app copy spells them
 * @returns {string}
 */
export function hiddenByNewerLine(noun, date, newest) {
  return `${noun} uploaded for ${date} — but staff are shown the newest one, dated ${newest}, so they won’t see this one.`;
}

/**
 * The date of a document of this kind filed NEWER than `date`, if the read answers within
 * `NEWEST_WAIT_MS` — otherwise null, and the card's own receipt is given. The same day is not newer:
 * an upload for a date already filed replaces it (the cards' `?` panels say so).
 * @param {string} date  'YYYY-MM-DD', just uploaded
 * @param {Promise<any>|null} newestP  `cfg.newest`'s answer, or null when the card asks nothing
 * @returns {Promise<string|null>}
 */
async function _newerThan(date, newestP) {
  if (!newestP) return null;
  /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
  const newest = await Promise.race([newestP, new Promise(r => { timer = setTimeout(() => r(null), NEWEST_WAIT_MS); })]);
  clearTimeout(timer);
  const d = newest?.date;
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d > date ? d : null;
}

/** Default accept predicate — PDF. @param {File} f */
export function isPdfFile(f) {
  return f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
}

/** Word (.docx) accept predicate. Matches by extension because Android often reports a .docx as
 *  application/zip or application/octet-stream (DOCX is a ZIP archive). @param {File} f */
export function isDocxFile(f) {
  return f.name.toLowerCase().endsWith('.docx')
    || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
}

/**
 * Wire one Operations upload card.
 * @param {{
 *   dateId: string, fileId: string, fileLabelId: string, uploadBtnId: string, feedbackId: string,
 *   uploadFn: (date: string, file: File, user: string, ...extra: any[]) => Promise<any>,
 *   currentUser: string|null,
 *   successMsg: (date: string, iso: string) => string,  // the date as app copy spells it (10 November 2026), then the ISO one
 *   btnLabel: string,
 *   logPrefix: string,
 *   maxDateOffsetDays?: number,               // date input cap = today + this (default 0). Huddle: 1.
 *   isAccepted?: (f: File) => boolean,        // default: a PDF or a Word (.docx) file
 *   rejectTypeMsg?: string,                   // default 'Please choose a PDF or Word (.docx) file'
 *   sigMismatchMsg?: string,                  // shown on a SIGNATURE_MISMATCH upload error
 *   whereToCheck?: string|((iso: string) => string),  // where to look after a sign-out mid-upload (default 'whether it saved')
 *   onUploaded?: (iso: string) => void,       // once the upload has landed, the newest ISO date of its kind the page knows: its own, or a newer one the receipt read (the Newsletter's ☰ button)
 *   transform?: (file: File, ctx: { setBtnText: (t: string) => void })
 *               => Promise<{ extraArgs?: any[], abortMsg?: string }>,  // e.g. DOCX→HTML → [htmlContent]
 *   noun?: string,                            // the kind, as the receipt names it ('Circular') — with `newest`
 *   newest?: () => Promise<{ date?: string }|null>,  // the newest of this kind; one dated after the upload hides it
 * }} cfg
 */
export function initDocUploadCard(cfg) {
  const dateInput = /** @type {HTMLInputElement} */ (document.getElementById(cfg.dateId));
  const fileInput = /** @type {HTMLInputElement} */ (document.getElementById(cfg.fileId));
  const fileLabel = document.getElementById(cfg.fileLabelId);
  const uploadBtn = /** @type {HTMLButtonElement} */ (document.getElementById(cfg.uploadBtnId));
  const feedback  = document.getElementById(cfg.feedbackId);
  if (!dateInput || !fileInput || !uploadBtn || !feedback || !fileLabel) return;

  // Every document card takes a PDF or a Word file, so that is the default; a card that takes less says so.
  const isAccepted   = cfg.isAccepted    || (f => isPdfFile(f) || isDocxFile(f));
  const rejectTypeMsg = cfg.rejectTypeMsg || 'Please choose a PDF or Word (.docx) file';
  const sigMismatchMsg = cfg.sigMismatchMsg
    || 'That file isn’t a valid PDF or Word document — please choose the original file';

  // Date default + max are recomputed on every submit, NOT frozen at page-init (v16.23). This is
  // a long-lived PWA: an Operations tab left open overnight would otherwise (a) upload an
  // untouched date under YESTERDAY — and these documents are date-keyed setDoc replaces, so it
  // OVERWRITES yesterday's real document and deletes its Storage file; (b) reject a correctly
  // TYPED today/tomorrow date against the stale max ("That date is in the future").
  // "Touched" is tracked with a listener (not a value comparison, which would misclassify an
  // admin who deliberately re-picked the same date).
  let _dateTouched = false;
  ['input', 'change'].forEach(ev => dateInput.addEventListener(ev, () => { _dateTouched = true; }));
  function _refreshDateBounds() {
    const _maxDate = new Date();
    _maxDate.setDate(_maxDate.getDate() + (cfg.maxDateOffsetDays || 0));
    dateInput.max = formatISO(_maxDate);
    if (!_dateTouched) {
      const today = formatISO(new Date());
      if (dateInput.value !== today) {
        dateInput.value = today;
        // Tell a progressive enhancement (date-picker.js) we changed the value programmatically.
        // A plain 'change' would wrongly flip _dateTouched (this is NOT a user edit), so use a
        // bespoke event that only refreshes the trigger label — keeps the label from lying when an
        // untouched Operations tab rolls over midnight and Upload re-defaults the date. (v17.41)
        dateInput.dispatchEvent(new CustomEvent('date-refreshed'));
      }
    }
  }
  _refreshDateBounds();
  // …and again whenever the brand date picker is about to open (v23.36). The v16.23 guard above
  // covers init and submit, which were the only two moments that existed when it was written; the
  // picker (date-picker.js, v17.41) reads `max` at OPEN time, so a tab left open past midnight
  // greyed out the real today and the only escape was a reload. Same fix, third moment.
  dateInput.addEventListener('date-picker-opening', () => _refreshDateBounds());

  function _reject(/** @type {string} */ msg) {
    /** @type {HTMLElement} */ (fileLabel).classList.remove('visible');
    uploadBtn.disabled = true;
    /** @type {HTMLElement} */ (feedback).textContent = msg;
    /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
    fileInput.value = '';
  }

  // True from Upload to its answer — the transform included, since a DOCX conversion is part of the
  // same upload. While it holds, nothing re-opens the card (header: ONE UPLOAD AT A TIME).
  let _uploading = false;
  /** Shut the card for an upload, or open it again once that upload has its answer.
   *  @param {boolean} on */
  function _setUploading(on) {
    _uploading = on;
    fileInput.disabled = on;
    // Operations defers an SW-update reload while this is set (operations-app.js `_opsBusy`).
    if (on) uploadBtn.dataset.uploading = 'true';
    else delete uploadBtn.dataset.uploading;
  }

  fileInput.addEventListener('change', () => {
    // A pick cannot land while the picker is disabled; if one reaches us anyway, the file in flight
    // is the one this card is answering for, and Upload must not come back for a second.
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
    if (file.size > MAX_UPLOAD_BYTES) { _reject('File too large — maximum 20 MB'); return; }
    /** @type {HTMLElement} */ (fileLabel).textContent = file.name;
    /** @type {HTMLElement} */ (fileLabel).classList.add('visible');
    uploadBtn.disabled = false;
  });

  uploadBtn.addEventListener('click', async () => {
    if (_uploading) return;   // one upload at a time — the header says why
    _refreshDateBounds();   // stale-tab guard — see the init comment (v16.23)
    const date = dateInput.value;
    const file = (fileInput.files || [])[0];
    if (!date || !file) return;
    // Backstop: the date-picker (date-picker.js) is now the primary guard — it hides the native
    // input and won't let an out-of-range day be selected. This submit-time check still enforces
    // `max` in case anything ever sets the value another way: a far-future date would otherwise
    // upload and, because the latest-document queries order by date desc, SHADOW the real current
    // document for every staff member until it's deleted (v16.19).
    if (dateInput.max && date > dateInput.max) {
      /** @type {HTMLElement} */ (feedback).textContent = 'That date is in the future — please choose a valid date.';
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
      return;
    }
    uploadBtn.disabled = true;
    // In flight until the answer below — every return path, and the finally, opens the card again.
    _setUploading(true);
    // Is a NEWER one of this kind already filed? Asked now, beside the upload, so the receipt need not
    // wait for it; a read that fails or is slow is no answer, and the card's own receipt stands.
    const newestP = cfg.newest ? sessionReady.then(() => cfg.newest?.()).catch(() => null) : null;
    /** @type {HTMLElement} */ (feedback).textContent = '';
    /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback';

    // Optional pre-upload transform (e.g. the Huddle's DOCX→HTML). It may set its own button
    // text (e.g. "Converting…") and either yield extra upload args or abort with a message.
    let extraArgs = [];
    if (cfg.transform) {
      let r;
      try {
        r = await cfg.transform(file, { setBtnText: t => { uploadBtn.textContent = t; } });
      } catch (err) {
        // A transform that REJECTS (rather than returning {abortMsg}) must not strand the button
        // disabled on "Converting…" with no recovery. Today's only transform (_convertHuddleDocx)
        // swallows its own throws, but the skeleton is generic — restore the button on any escape (v16.19).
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
      // sessionReady: a returning admin skips the login handler, so auth.currentUser may still be
      // null when the page opens — awaiting prevents a fast click hitting a permission failure.
      await sessionReady;
      // Through the page's write gate (header): refused before it starts while an earlier write is
      // unconfirmed, and counted as unconfirmed itself if the account goes before it is.
      await runGatedWrite(() => cfg.uploadFn(date, file, cfg.currentUser || '', ...extraArgs));
      // The date in app copy's own spelling ("10 November 2026" — a date with its year is in full), never
      // the ISO key it was filed under (whole-app review, 10 Nov 2026).
      const shown = formatDayMonthYear(parseISODate(date));
      const newer = await _newerThan(date, newestP);
      /** @type {HTMLElement} */ (feedback).textContent = newer && cfg.noun
        ? hiddenByNewerLine(cfg.noun, shown, formatDayMonthYear(parseISODate(newer)))
        : cfg.successMsg(shown, date);
      // THE NEWEST THE PAGE NOW KNOWS, not merely what was filed (18 Nov 2026): a back-dated upload told the
      // Newsletter's ☰ button its own old date, and on a device that had never asked, the button hid for an
      // issue the receipt had just read as newer.
      cfg.onUploaded?.(newer ?? date);
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--ok';
      fileInput.value = '';
      /** @type {HTMLElement} */ (fileLabel).textContent = '';
      /** @type {HTMLElement} */ (fileLabel).classList.remove('visible');
    } catch (err) {
      console.error(`[${cfg.logPrefix}] Upload failed:`, err);
      // "Try again" is the wrong instruction for a SUPERSEDED upload (v21.86): somebody else saved
      // for this date while ours was in flight, and retrying would simply overwrite their file with
      // no one having decided that. The admin needs to know a newer one exists, then choose.
      // "Try again" is also wrong for an UNCONFIRMED one (v21.96): the write may have landed, so
      // the honest instruction is to look before repeating it. Saying "failed" would be a claim we
      // deliberately refused to make one layer down.
      // An account that went mid-upload, or an earlier write left unconfirmed, comes FIRST, in the
      // app's own sentence for each (claim-retry.js): the first is answered by signing in again,
      // never by the "connection dropped" line, which is about a read that could not answer.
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

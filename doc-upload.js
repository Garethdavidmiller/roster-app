// @ts-check
/**
 * doc-upload.js — shared admin upload-card wiring for the Operations document uploads (Weekly Retail
 * Circular, Marylebone Newsletter, Daily Huddle).
 *
 * Owns: the file-picker → validate (type + 20 MB cap) → optional pre-upload transform → upload → feedback
 * skeleton, plus the today/tomorrow date cap — once, for the three cards.
 * Does NOT own: the Firestore/Storage upload itself (firebase-client.js
 * uploadCircular/uploadNewsletter/uploadHuddle), nor any card-specific transform (e.g. the Huddle's Mammoth
 * DOCX→HTML conversion — that stays in huddle.js, where its CDN SRI hash is patched).
 *
 * Per-card differences are passed as config: accepted file types, an optional async `transform` that yields
 * extra args for the upload fn (the Huddle passes its htmlContent), the date offset (Huddle caps at tomorrow
 * — sent the evening before), the upload fn, and the copy.
 *
 * ── ONE UPLOAD AT A TIME, PER CARD (whole-app review, 10 Nov 2026) ─────────────────────────────
 * From Upload to its answer the card is SHUT: the file picker is disabled, a pick that reaches the handler
 * anyway changes nothing, and a second press is ignored. Re-opened by a new pick, an admin who noticed the
 * wrong Circular and picked the right one ran two uploads for one date side by side: both reported success,
 * whichever COMMITTED last became the live document (the wrong file as often as not), the other sat in
 * Storage unreferenced, and the first to finish ended the card's upload — Operations' sign that a reload
 * must wait (`docUploadInFlight`) — while the second still ran.
 *
 * ── A CARD MAY ASK BEFORE IT REPLACES (docs-notifs-2, 18 Dec 2026) ────────────────────────────────
 * An upload for a date already filed REPLACES that document. A card with `replacing` (the Huddle's — the flow files
 * documents nobody on the page put there) reads the chosen date first and, when something is filed, asks; Cancel
 * sends nothing. The read is advisory: one that fails or is slow goes on as before.
 *
 * ── THE UPLOAD IS A WRITE LIKE ANY OTHER (AUTH_AND_SESSIONS 22) ────────────────────────────────
 * It goes through `runGatedWrite` (claim-retry.js): refused while an earlier write on this page is
 * unconfirmed, and counted as one itself when it ends with the account gone — which keeps Operations' busy
 * check holding an update once this card's button has come back. Its outcomes are worded by
 * `unconfirmedWriteLine`, the app's one sentence for each.
 */

import { formatDayMonthYear, londonDate, formatISO, parseISODate } from './date-format.js';
import { sessionReady } from './session.js';
import { runGatedWrite, unconfirmedWriteLine } from './claim-retry.js';

/** THE document upload cap, in MB — the one place it is edited. `npm run generate:copies` writes it into
 *  storage.rules (the three upload blocks) and functions/index.js (`MAX_FILE_BYTES`), so the browser, Storage and
 *  the Functions refuse at one size (generate-copies.mjs → upload-cap says what each disagreement cost). */
export const MAX_UPLOAD_MB = 20;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/** The cards with an upload between Upload and its answer, by their button. */
const _cardsUploading = new Set();

/**
 * Whether any upload card is between Upload and its answer: Operations holds an update's reload while it is
 * (operations-app.js `_opsBusy`). It was a `data-uploading` attribute the page looked for in the markup — a
 * convention two files kept between them, which an edit to either could break unseen (an audit, 18 Dec 2026).
 * @returns {boolean}
 */
export const docUploadInFlight = () => _cardsUploading.size > 0;

/** How long a card waits for an advisory read — whether a document is already filed for the date, and whether a
 *  newer one hides the upload — before it goes on without the answer. */
const NEWEST_WAIT_MS = 3000;

/** `p`'s answer, or null once `NEWEST_WAIT_MS` has passed without one. @template T @param {Promise<T>} p
 *  @returns {Promise<T|null>} */
async function _within(p) {
  /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
  try {
    return await Promise.race([p, new Promise(r => { timer = setTimeout(() => r(null), NEWEST_WAIT_MS); })]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The receipt for an upload a NEWER document of its kind hides. Staff are only ever shown the newest of
 * each kind — every viewer reads the latest `date`, and the server announces nothing older — so a
 * back-dated upload is filed and never offered, and its receipt must not say
 * staff will see it. @param {string} noun 'Huddle' | 'Circular' | 'Newsletter' @param {string} date
 * @param {string} newest  both dates as app copy spells them
 * @returns {string}
 */
function hiddenByNewerLine(noun, date, newest) {
  return `${noun} uploaded for ${date} — but staff are shown the newest one, dated ${newest}, so they won’t see this one.`;
}

/**
 * A document of this kind filed NEWER than `date`, if the read answers within `NEWEST_WAIT_MS` — otherwise null, and
 * the card's own receipt is given. Whether it is newer goes by the date it is FILED under, because that is the order
 * staff are shown documents in; the same day is not newer: an upload for a date already filed replaces it (the cards'
 * `?` panels say so). What the receipt and `onUploaded` are told is the day it is FOR (`dayFor`), where a card's kind
 * has one — the flow's evening Huddle, filed under today, is tomorrow's (docs-notifs-16).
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
 *   newest?: () => Promise<{ date?: string, dayFor?: string|null }|null>,  // the newest of this kind by filed date (one filed after the upload hides it); `dayFor` names it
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

  // Every document card takes a PDF or a Word file, so that is the default; a card that takes less says so.
  const isAccepted   = cfg.isAccepted    || (f => isPdfFile(f) || isDocxFile(f));
  const rejectTypeMsg = cfg.rejectTypeMsg || 'Please choose a PDF or Word (.docx) file';
  const sigMismatchMsg = cfg.sigMismatchMsg
    || 'That file isn’t a valid PDF or Word document — please choose the original file';

  // Date default + max are recomputed on every submit, NOT frozen at page-init. An Operations tab left open
  // overnight would otherwise (a) upload an untouched date under YESTERDAY — these are date-keyed setDoc
  // replaces, so it OVERWRITES yesterday's real document and deletes its Storage file; (b) reject a correctly
  // TYPED today/tomorrow against the stale max. "Touched" is tracked with a listener, not a value comparison
  // (which would misread an admin who deliberately re-picked the same date).
  let _dateTouched = false;
  ['input', 'change'].forEach(ev => dateInput.addEventListener(ev, () => { _dateTouched = true; }));
  // LONDON's day, not the device's (5 Dec 2026), as the roster week and the leave sheet ask: a laptop on UTC
  // between midnight and 01:00 in summer still read yesterday, and an untouched date replaced yesterday's document.
  function _refreshDateBounds() {
    const _today = londonDate(Date.now());
    const _maxDate = new Date(_today);
    _maxDate.setDate(_maxDate.getDate() + (cfg.maxDateOffsetDays || 0));
    dateInput.max = formatISO(_maxDate);
    if (!_dateTouched) {
      const today = formatISO(_today);
      if (dateInput.value !== today) {
        dateInput.value = today;
        // Tell a progressive enhancement (date-picker.js) we changed the value programmatically. A plain
        // 'change' would wrongly flip _dateTouched (this is NOT a user edit), so a bespoke event refreshes
        // only the trigger label — which then cannot lie when an untouched tab rolls over midnight.
        dateInput.dispatchEvent(new CustomEvent('date-refreshed'));
      }
    }
  }
  _refreshDateBounds();
  // …and again whenever the brand date picker is about to open: it reads `max` at OPEN time (date-picker.js),
  // so a tab left open past midnight greyed out the real today with a reload the only escape. The same guard,
  // a third moment.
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
    // Operations defers an SW-update reload while this is set (`docUploadInFlight`).
    if (on) _cardsUploading.add(uploadBtn);
    else _cardsUploading.delete(uploadBtn);
  }

  /**
   * May this upload replace what is filed for `date`? Asked only by a card with `replacing` (the Huddle's), with the
   * card already shut. The READ is advisory, as the receipt's is: one that fails or is slow goes on without asking,
   * and the upload does what it always did. Only the admin's Cancel stops it.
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
    // A dialog that fails to answer is not a yes: nothing is replaced that nobody chose to replace.
    return (await r.ask({ ...q, confirmLabel: 'Replace it', cancelLabel: 'Cancel' }).catch(() => false)) === true;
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
    if (file.size > MAX_UPLOAD_BYTES) { _reject(`File too large — maximum ${MAX_UPLOAD_MB} MB`); return; }
    /** @type {HTMLElement} */ (fileLabel).textContent = file.name;
    /** @type {HTMLElement} */ (fileLabel).classList.add('visible');
    uploadBtn.disabled = false;
  });

  uploadBtn.addEventListener('click', async () => {
    if (_uploading) return;   // one upload at a time — the header says why
    _refreshDateBounds();   // stale-tab guard — see the init comment
    const date = dateInput.value;
    const file = (fileInput.files || [])[0];
    if (!date || !file) return;
    // Backstop: the date picker is the primary guard (it hides the native input and won't let an out-of-range
    // day be selected), but this still enforces `max` should anything set the value another way — a
    // far-future date would, because the latest-document queries order by date desc, SHADOW the real current
    // document for every member until deleted.
    if (dateInput.max && date > dateInput.max) {
      // The Huddle allows tomorrow, so the date it refuses is not merely "in the future".
      /** @type {HTMLElement} */ (feedback).textContent = cfg.maxDateOffsetDays === 1
        ? 'That date is too far ahead — choose today or tomorrow.'
        : cfg.maxDateOffsetDays ? 'That date is too far ahead — choose an earlier date.'
        : 'That date is in the future — choose today or an earlier date.';
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--err';
      return;
    }
    uploadBtn.disabled = true;
    // In flight until the answer below — every return path, and the finally, opens the card again.
    _setUploading(true);
    if (!(await _mayReplace(date))) {
      // Nothing was sent. The file stays picked, so choosing another date and pressing Upload is one step.
      /** @type {HTMLElement} */ (feedback).textContent =
        `Not uploaded — the ${cfg.noun || 'document'} already filed for ${formatDayMonthYear(parseISODate(date))} is unchanged.`;
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback';
      uploadBtn.disabled = false;
      uploadBtn.textContent = cfg.btnLabel;
      _setUploading(false);
      return;
    }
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
        // A transform that REJECTS (rather than returning {abortMsg}) must not strand the button disabled on
        // "Converting…": today's only transform (_convertHuddleDocx) swallows its own throws, but the
        // skeleton is generic.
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
      // THE NEWEST THE PAGE NOW KNOWS, not merely what was filed: a back-dated upload must not tell the
      // Newsletter's ☰ button its own old date (on a device that had never asked, the button hid for an issue
      // the receipt had just read as newer).
      cfg.onUploaded?.(newer ?? date);
      /** @type {HTMLElement} */ (feedback).className = 'huddle-feedback huddle-feedback--ok';
      fileInput.value = '';
      /** @type {HTMLElement} */ (fileLabel).textContent = '';
      /** @type {HTMLElement} */ (fileLabel).classList.remove('visible');
    } catch (err) {
      console.error(`[${cfg.logPrefix}] Upload failed:`, err);
      // "Try again" is wrong for a SUPERSEDED upload: somebody else saved for this date while ours was in
      // flight, and retrying would overwrite their file with nobody having decided that — the admin needs to
      // know a newer one exists, then choose. And for an UNCONFIRMED one: the write may have landed, so the
      // honest instruction is to look before repeating it; "failed" would be a claim refused one layer down.
      // An account that went mid-upload, or an earlier write left unconfirmed, comes FIRST, in the app's own
      // sentence for each (claim-retry.js): the first is answered by signing in again, never by the
      // "connection dropped" line, which is about a read that could not answer.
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

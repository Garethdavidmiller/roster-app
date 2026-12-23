// @ts-check
/**
 * paycalc-lightboxes.js — Lightbox and overlay initialisation for paycalc.html.
 *
 * Owns: About panel, the `?` panels' wiring (the shared Tips panel; content in paycalc-help.js), when the page's one
 * notice may ask for the screen (`showPayNotice`; the notice is paycalc-notice.js), Decimal hours converter card, the data-ownership prompt and the developer-only payslip actuals import.
 * Does NOT own: pay calculation (paycalc-price-and-paint.js), period arithmetic (paycalc-periods.js), settings
 * persistence (paycalc-settings.js).
 * Edit here for: lightbox content, the decimal converter's wiring (its reading and its
 * words are `decimalHoursText`, paycalc-inputs.js, which is pure and unit-tested).
 */

import { createLightbox, initCardCollapse } from './overlay.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { HELP_CONTENT } from './paycalc-help.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { showPremiumNotice } from './paycalc-notice.js';
import { showPremiumCard } from './paycalc-money-banner.js';
import { decimalHoursText } from './paycalc-inputs.js';
import { hasPendingLegacyMigration, resolveLegacyMigration,
         readPayslipActuals, writePayslipActuals, clearPayslipActuals, isActualsDev } from './paycalc-migrations.js';
import { getLoggedMember } from './paycalc-settings.js';

import { setStatus } from './status-text.js';

/**
 * The page chrome every Pay Calculator view needs, the refusal card's included: the About panel (lifecycle,
 * SW status, bug link and print button are the shared about-lightbox.js) and the header logo as a
 * back-to-calendar button — About opens from the drawer head. Returns About's OPEN, for `initNavPanel`'s
 * `onLogoClick`, never the object (about-lightbox.js says what that cost).
 *
 * Its own export because the unsupported-role card wires the drawer too, and without this the drawer head and
 * the header logo did nothing there. The refusal opens none of the page's other lightboxes, so it cannot take
 * them all.
 * @returns {(() => void)|null}
 */
export function initPaycalcAbout() {
  const about = initAboutLightbox({
    appLabel: 'Marylebone Roster — Pay Calculator',
    getUserName: () => getLoggedMember()?.name,
  });
  wireHeaderLogo();   // the header logo goes back to the calendar (about-lightbox.js)
  return about?.open ?? null;
}

/**
 * Initialise all paycalc lightboxes and the decimal hours converter. Returns the openAboutLightbox handle for
 * initNavPanel, and `showPayNotice` — the opener of this page's one-time notice, DEFERRED rather than fired
 * here (see the note below).
 *
 * @returns {{ openAboutLightbox: (() => void)|null, showPayNotice: () => void }}
 */
export function initPaycalcLightboxes() {
  // One-time notices must not stack — overlay.js manages a single active overlay (history entry + focus
  // trap), so two open at once fight over Back/Escape/Tab.
  //
  // THE PAGE'S NOTICE GOES LAST, ALWAYS — the Holiday Pay Premium estimate notice (paycalc-notice-order.test.mjs).
  // Notices are the lowest-stakes things this page can open: the ownership prompt guards another member's pay data and forces a reload, and
  // the forced set-password overlay is a block the member has to satisfy. Two guards, catching different
  // cases:
  //
  //   `_ownerPending`  — a WILL-OPEN guard, read here, before the ownership prompt has opened.
  //   `openNoticeIfClear` — an IS-OPEN guard, read at open time, for anything already on screen.
  //
  // Neither can see the forced password overlay, decided AFTER an auth round-trip while this runs
  // synchronously at init — so the opener is returned rather than called, and the coordinator invokes it once
  // `initPasswordForce` has settled. Deferring never loses the notice: `openNoticeIfClear` leaves it
  // unflagged, so it returns on the next load.
  const _ownerPending = hasPendingLegacyMigration(getLoggedMember()?.name);

  // ── ABOUT LIGHTBOX ──────────────────────────────────────────────────────────
  const openAboutLightbox = initPaycalcAbout();

  // ── THE ? PANELS ─────────────────────────────────────────────────────────────
  // The shared Tips panel (tips-lightbox.js), opened by each card's `.btn-card-tips[data-card]` as on
  // every other card page, with the content in paycalc-help.js.
  initTipsLightbox(HELP_CONTENT);

  // ── THE PAGE'S ONE NOTICE ── the Holiday Pay Premium estimate (paycalc-notice.js), asked for when the coordinator says. HELD,
  // and left for the next load, on one that opened at a card (any `#…`) or puts up the ownership prompt.
  const _held = window.location.hash !== '' || _ownerPending;
  const showPayNotice = () => { showPremiumNotice({ held: _held, openPremiumCard: showPremiumCard }); };

  // ── DECIMAL HOURS CONVERTER ─────────────────────────────────────────────────
  (function () {
    const toggle = document.getElementById('decimalConverterToggle');
    const body   = document.getElementById('decimalConverterBody');
    const input  = /** @type {HTMLInputElement|null} */ (document.getElementById('decimalHrsInput'));
    const result = document.getElementById('decimalHrsResult');
    if (!toggle || !body || !input || !result) return;

    initCardCollapse('decimalConverterToggle', 'decimalConverterBody',
      'decimalConverterChevron', (/** @type {boolean} */ open) => { if (open) input.focus(); });

    // The reading and the words are `decimalHoursText` (paycalc-inputs.js), pure and unit-tested —
    // it reads "7,5" from a decimal-comma keypad as 7.5, which a bare parseFloat read as 7.
    function convert() {
      /** @type {HTMLElement} */ (result).textContent = decimalHoursText(/** @type {HTMLInputElement} */ (input).value);
    }

    input.addEventListener('input', convert);
  })();

  // ── SHARED-DEVICE DATA OWNERSHIP PROMPT ─────────────────────────────────────
  // If the device has unclaimed legacy/shared paycalc data and the signed-in member hasn't resolved
  // ownership, ask before any of it is assigned — never "first member to load inherits it", wrong on a shared
  // phone. The ✕ ("decide later") leaves the data untouched and the prompt reappears next load. Runs after
  // loadSettings (initPaycalcLightboxes is the last init step), so the calculator already shows the member's
  // own namespaced view behind the prompt.
  (function () {
    const memberName = getLoggedMember()?.name;
    if (!hasPendingLegacyMigration(memberName)) return;
    const lb = document.getElementById('dataOwnerLightbox');
    if (!lb) return;
    const owner = createLightbox({
      overlay:  lb,
      content:  /** @type {Element|undefined} */ (document.getElementById('dataOwnerContent') ?? undefined),
      closeBtn: /** @type {Element|undefined} */ (document.getElementById('dataOwnerClose') ?? undefined),
    });
    document.getElementById('dataOwnerMine')?.addEventListener('click', () => {
      resolveLegacyMigration(memberName, 'mine');
      window.location.reload();   // reload so loadSettings reads the just-moved data
    });
    document.getElementById('dataOwnerFresh')?.addEventListener('click', () => {
      resolveLegacyMigration(memberName, 'fresh');
      window.location.reload();
    });
    owner.open();
  })();

  // ── OWNER-ONLY PAYSLIP ACTUALS IMPORT (device-local) ────────────────────────
  // Real payslip figures are never served. The developer account seeds them once per device here;
  // paycalc-price-and-paint.js/-hpp-reads.js then show the actual-vs-estimate comparison from localStorage. Never visible to
  // anybody else.
  (function () {
    if (!isActualsDev(getLoggedMember())) return;
    const trigger = document.getElementById('actualsImportBtn');
    const lb      = document.getElementById('actualsLightbox');
    if (!trigger || !lb) return;
    trigger.hidden = false;

    const input  = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('actualsInput'));
    const status = document.getElementById('actualsStatus');
    // See the note in login-overlay.js — this one shadowed the shared setStatus too.
    const setActualsStatus = (/** @type {string} */ msg) => setStatus(status, msg);

    const dialog = createLightbox({
      overlay:  lb,
      content:  /** @type {Element|undefined} */ (document.getElementById('actualsContent') ?? undefined),
      closeBtn: /** @type {Element|undefined} */ (document.getElementById('actualsClose') ?? undefined),
      onOpen() {
        const stored = readPayslipActuals();
        const n = Object.keys(stored).length;
        if (input) input.value = n ? JSON.stringify(stored, null, 1) : '';
        setActualsStatus(n ? `${n} period${n !== 1 ? 's' : ''} stored on this device.`
                    : 'No actuals stored on this device.');
      },
    });

    trigger.addEventListener('click', () => dialog.open());

    document.getElementById('actualsImport')?.addEventListener('click', () => {
      const raw = (input?.value || '').trim();
      if (!raw) { setActualsStatus('Paste your JSON first.'); return; }
      let parsed;
      try { parsed = JSON.parse(raw); }
      catch { setActualsStatus('That is not valid JSON — check the text and try again.'); return; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setActualsStatus('Expected a JSON object keyed by payday date.'); return;
      }
      const keys = Object.keys(parsed);
      // Require the numeric fields the result display reads (gross/tax/ni/net), so a
      // malformed paste can never reach fmt(undefined) and TypeError inside calculate().
      // sl/varPay are optional (absent when missing), but a NUMBER when given: a text varPay summed as
      // text in the premium estimate (paycalc-hpp-reads.js).
      const _num = ['gross', 'tax', 'ni', 'net'];
      const isNum = (/** @type {unknown} */ v) => typeof v === 'number' && isFinite(v);
      const ok = keys.length > 0 && keys.every(k =>
        /^\d{4}-\d{2}-\d{2}$/.test(k) && parsed[k] && typeof parsed[k] === 'object' &&
        _num.every(f => isNum(parsed[k][f])) &&
        ['sl', 'varPay'].every(f => parsed[k][f] == null || isNum(parsed[k][f])));
      if (!ok) { setActualsStatus('Each key must be a YYYY-MM-DD date with numeric gross, tax, ni and net (and sl and varPay, if given).'); return; }
      // Success is what storage READS BACK, never the count pasted in: a write the browser refused
      // must never say "Imported" and reload, taking the pasted text with the page. On a failure the
      // page stays, the text stays in its box, and the status line says so.
      if (!writePayslipActuals(parsed)) {
        setActualsStatus('These figures could not be saved on this device. Your text is still in the box, so you can try again.');
        return;
      }
      const n = keys.length;
      setActualsStatus(`Imported ${n} period${n !== 1 ? 's' : ''}. Reloading…`);
      window.location.reload();
    });

    document.getElementById('actualsClear')?.addEventListener('click', () => {
      if (!clearPayslipActuals()) {
        setActualsStatus('The stored figures could not be removed from this device. Please try again.');
        return;
      }
      setActualsStatus('Cleared. Reloading…');
      window.location.reload();
    });
  })();

  return { openAboutLightbox, showPayNotice };
}

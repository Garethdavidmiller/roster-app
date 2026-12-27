// @ts-check
/**
 * paycalc-lightboxes.js — lightbox and overlay initialisation for paycalc.html.
 *
 * Owns: the About panel, the `?` panels' wiring (content in paycalc-help.js), when the page's one notice may ask for
 * the screen (`showPayNotice`; the notice is paycalc-notice.js), the decimal hours converter's wiring (its words are
 * `decimalHoursText`, paycalc-inputs.js), the data-ownership prompt and the developer-only payslip actuals import.
 */

import { createLightbox, initCardCollapse, arriving } from './overlay.js';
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
 * The page chrome every Pay Calculator view needs: the About panel and the header logo as a back-to-calendar button.
 * Returns About's OPEN, for `initNavPanel`'s `onLogoClick`, never the object (about-lightbox.js says why).
 *
 * Its own export because the unsupported-role card wires the drawer too, and opens none of the other lightboxes.
 * @param {() => void} [onLogo]  what the header logo does, where the page asks before leaving
 * @returns {(() => void)|null}
 */
export function initPaycalcAbout(onLogo) {
  const about = initAboutLightbox({
    appLabel: 'Marylebone Roster — Pay Calculator',
    getUserName: () => getLoggedMember()?.name,
  });
  wireHeaderLogo(onLogo);
  return about?.open ?? null;
}

/**
 * Initialise all paycalc lightboxes and the decimal hours converter. Returns the openAboutLightbox handle for
 * initNavPanel, and `showPayNotice`, the opener of this page's one-time notice, DEFERRED rather than fired here.
 *
 * @param {{ onLogo?: () => void }} [opts]
 * @returns {{ openAboutLightbox: (() => void)|null, showPayNotice: () => void }}
 */
export function initPaycalcLightboxes({ onLogo } = {}) {
  // Notices must not stack: overlay.js manages a single active overlay, so two open at once fight over Back/Escape/Tab.
  //
  // THE PAGE'S NOTICE GOES LAST, ALWAYS (paycalc-notice-order.test.mjs): the ownership prompt guards another member's
  // pay data and the forced set-password overlay is a block the member must satisfy. Two guards, for different cases:
  //   `_ownerPending`     — WILL OPEN: read here, before the ownership prompt has opened.
  //   `openNoticeIfClear` — IS OPEN: read at open time, for anything already on screen.
  //
  // Neither can see the forced password overlay, decided AFTER an auth round-trip, so the opener is returned and the
  // coordinator calls it once `initPasswordForce` has settled. A deferred notice is left unflagged, so it returns.
  const _ownerPending = hasPendingLegacyMigration(getLoggedMember()?.name);

  // ── About ──
  const openAboutLightbox = initPaycalcAbout(onLogo);

  // ── The ? panels ──
  initTipsLightbox(HELP_CONTENT);

  // ── The page's one notice ── HELD for the next load on one that opened at a card (any `#…`) or puts up the
  // ownership prompt.
  const _held = window.location.hash !== '' || _ownerPending;
  const showPayNotice = () => { showPremiumNotice({ held: _held, openPremiumCard: showPremiumCard }); };

  // ── Decimal hours converter ──
  (function () {
    const toggle = document.getElementById('decimalConverterToggle');
    const body   = document.getElementById('decimalConverterBody');
    const input  = /** @type {HTMLInputElement|null} */ (document.getElementById('decimalHrsInput'));
    const result = document.getElementById('decimalHrsResult');
    if (!toggle || !body || !input || !result) return;

    initCardCollapse('decimalConverterToggle', 'decimalConverterBody',
      'decimalConverterChevron', (/** @type {boolean} */ open) => { if (open) input.focus(); });

    function convert() {
      /** @type {HTMLElement} */ (result).textContent = decimalHoursText(/** @type {HTMLInputElement} */ (input).value);
    }

    input.addEventListener('input', convert);
  })();

  // ── Shared-device data ownership prompt ──
  // With unclaimed legacy/shared paycalc data on the device, ask before any of it is assigned: never "first member to
  // load inherits it", wrong on a shared phone. The ✕ leaves the data untouched and the prompt returns next load. Runs
  // after loadSettings, so the calculator behind it already shows the member's own namespaced view.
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
    arriving();   // it comes up over whatever was about to be tapped, and one of its answers deletes
  })();

  // ── Developer-only payslip actuals import (device-local) ──
  // Real payslip figures are never served: the developer account seeds them once per device here, and the comparison
  // reads them from localStorage. Never visible to anybody else.
  (function () {
    if (!isActualsDev(getLoggedMember())) return;
    const trigger = document.getElementById('actualsImportBtn');
    const lb      = document.getElementById('actualsLightbox');
    if (!trigger || !lb) return;
    trigger.hidden = false;

    const input  = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('actualsInput'));
    const status = document.getElementById('actualsStatus');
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
      // Require the numeric fields the result display reads, so a malformed paste can never TypeError inside
      // calculate(). sl/varPay are optional, but a NUMBER when given: a text varPay would be summed as text in the
      // premium estimate.
      const _num = ['gross', 'tax', 'ni', 'net'];
      const isNum = (/** @type {unknown} */ v) => typeof v === 'number' && isFinite(v);
      const ok = keys.length > 0 && keys.every(k =>
        /^\d{4}-\d{2}-\d{2}$/.test(k) && parsed[k] && typeof parsed[k] === 'object' &&
        _num.every(f => isNum(parsed[k][f])) &&
        ['sl', 'varPay'].every(f => parsed[k][f] == null || isNum(parsed[k][f])));
      if (!ok) { setActualsStatus('Each key must be a YYYY-MM-DD date with numeric gross, tax, ni and net (and sl and varPay, if given).'); return; }
      // Success is what storage READS BACK, never the count pasted in: a refused write must never say "Imported" and
      // reload, taking the pasted text with the page.
      if (!writePayslipActuals(parsed)) {
        setActualsStatus('These figures couldn’t be saved on this device. Your text is still in the box, so you can try again.');
        return;
      }
      const n = keys.length;
      setActualsStatus(`Imported ${n} period${n !== 1 ? 's' : ''}. Reloading…`);
      window.location.reload();
    });

    document.getElementById('actualsClear')?.addEventListener('click', () => {
      if (!clearPayslipActuals()) {
        setActualsStatus('The stored figures couldn’t be removed from this device. Try again.');
        return;
      }
      setActualsStatus('Cleared. Reloading…');
      window.location.reload();
    });
  })();

  return { openAboutLightbox, showPayNotice };
}

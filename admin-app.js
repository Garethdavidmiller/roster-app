// @ts-check
/**
 * admin-app.js — the coordinator for admin.html.
 *
 * Owns: sign-in and the session, the member bar and week navigation, the unsaved-changes guard, the over-allowance
 * bar's wiring, the kept week draft, and starting every card's module.
 * Does NOT own: the week grid (admin-week-editor.js) and its bulk bar (admin-bulk-bar.js), one press of Save
 * (admin-week-save-flow.js), what a save writes (admin-overrides.js), the allowance banner (admin-al-banner.js), or
 * the AL and Absence cards (admin-al.js, admin-sick.js, admin-range-booking.js). The roster PDF review and staff
 * account set-up are Operations' (operations-app.js).
 */

import { CONFIG, teamMembers, linkableDate } from './roster-data.js';
import { formatISO } from './date-format.js';
import { isRestGap } from './admin-period-dates.js';
import { auth, writeWithClaimRetry } from './firebase-client.js';
import { askBeforeSignOut, askBeforeLeavingByLink, signOutAndLeave, warnOnUnload, keepDraftWhenHidden, onReturnToPage, onNewDay, leaveAfterAsking, DISCARD_QUESTION } from './page-session.js';
import { startPage } from './page-start.js';
import { createDraftSlot, weekRestoredLine } from './unsaved-draft.js';
import { getSession, clearSession, sessionReady, reconcileExpiredIdentity } from './session.js';
import { navGatesFor } from './auth-policy.js';
import { deleteIfUnchanged, landWrite, allowanceFiguresState, allowanceFiguresHeld, whenAllowanceFigures, onAllowanceFiguresSettled } from './admin-override-store.js';
import { allowanceSheetLine } from './al-allowance-state.js';
import { PILL_TYPES, getAllOverrides, buildMemberDateMap, initOverrides, loadOverrides, renderWeekGrid, updateWeekNavLabel, renderTable, executeSave, formatDisplay, resetBulkPills, updateSaveBtn, resetTableMemberFilter, _hasStagedEdits, isSaveInFlight, sendAlone, hasOverrideAuthorityFor, ensureMemberLoaded, sendingDays } from './admin-overrides.js';
import { readWeekDraft, applyWeekDraft, unsavedWeekDraft, keptWeekDraft } from './admin-week-row-state.js';
import { typePillHtml } from './admin-shift-types.js';
import { syncWeekAfterOwnWrite } from './admin-own-write.js';
import { weekStepTarget, sameWeek } from './admin-shift-rules.js';
import { initLeaveYearPanel } from './admin-leave-year.js';
import { setLeaveYear } from './admin-leave-year-save.js';
import { initALSection } from './admin-al.js';
import { createConfirmBar } from './admin-confirm-bar.js';
import { initSickSection } from './admin-sick.js';
import { initSelectSheets } from './select-sheet.js';
import { openDatePicker } from './date-picker.js';

import { lsGet, lsSet, lsDel } from './ls.js';
import { SELECTED_MEMBER } from './storage-keys.js';
import { initNavPanel } from './nav-panel.js';
import { initCardCollapse, createLightbox, confirmDialog, watchScrollFade } from './overlay.js';
import { refusePrintKey } from './print-notice.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { CARD_TIPS } from './admin-tips.js';
import { consumesEntitlement, costsWithoutSpareCap, winningEntriesOfType } from './al-entitlement.js';
import { christmasLeaveByYear, christmasLeaveDates } from './christmas-leave.js';
import { createWeekSave } from './admin-week-save-flow.js';
import { createBookedPeriods } from './admin-booked-periods.js';
import { createPeriodDelete } from './admin-period-delete.js';
import { alFigureYear } from './admin-al-year.js';
import { createAlBanner } from './admin-al-banner.js';
import { registerServiceWorker, reloadWhenNotBusy } from './sw-register.js';
import { markPageReady } from './perf-reporter.js';


import { createFeedback } from './admin-feedback.js';
import { createUndo } from './admin-undo.js';
import { initAdminWeekSwipe } from './admin-week-swipe.js';
import { resolveDeepLink, createDeepLinkLanding, createDayArrival } from './admin-deep-link.js';
import { openAskedDay } from './admin-week-editor.js';
import { withSlowSaveNotice, writesInFlight } from './slow-save.js';
import { initWeekHead } from './admin-week-head.js';
import { showLeaveNotice } from './admin-notice.js';
import { scrollMotion } from './card-collapse.js';

/**
 * Admin's sign-in card (login-overlay.js → `about`; owner decision): Pay's arrangement, with Pay's own-name clause
 * word for word. The footnote is a shared screen's way out.
 * @type {Readonly<{ lines: readonly string[], footnote: string }>}
 */
const ADMIN_SIGN_IN_ABOUT = Object.freeze({
    lines: Object.freeze([
        'Record your annual leave, absences and shift changes, so they show on the Calendar.',
        'It keeps them under your own name, so you sign in as yourself.',
    ]),
    footnote: 'On a shared screen, sign out from the menu when you finish.',
});

/**
 * Open a collapsible card body from code, with the chevron's `aria-expanded`: `initCardCollapse` syncs that only on a
 * click, so a class-only `.open` would read "collapsed".
 * @param {Element|null} body
 * @param {Element|null} chevron
 */
function openCollapsibleCard(body, chevron) {
    if (body) body.classList.add('open');
    if (chevron) {
        chevron.classList.add('open');
        chevron.setAttribute('aria-expanded', 'true');
    }
}


/**
 * The coordinator body. admin-boot.js calls it once (the CSP blocks an inline call), so a test can import it without
 * touching the DOM. The in-place sign-in calls the nested initAuthorised(), NOT init(), so wiring happens once.
 */
export function init() {
    initWeekHead();

    /** Where an `admin.html#…` arrival scrolls to. In here because at module scope it would touch `window` on import. */
    const _landing = createDeepLinkLanding(window);
    const _dayAsked = createDayArrival(window, openAskedDay);
    // ?logout clears the session, for when the sign-out button cannot be reached.
    if (new URLSearchParams(location.search).has('logout')) {
        clearSession();
        history.replaceState(null, '', location.pathname);
    }

    // Tear down a privileged Firebase identity whose LOCAL session has expired, so a deep link cannot keep an old
    // credential live. Safe fire-and-forget: a no-op on a valid session, and it stands down for a sign-in.
    reconcileExpiredIdentity().catch(() => {});

    // `let`: an in-place sign-in reads them again. The AL and Absence cards read currentUser through a getter, so
    // `changedBy` stays right.
    let currentUser = getSession()?.name ?? null, currentIsAdmin = false, currentIsManager = false;
    /** Who is signed in, and their role — ONE derivation, at load and after an in-place sign-in. */
    function readIdentity() {
        currentUser      = getSession()?.name ?? null;
        currentIsAdmin   = CONFIG.ADMIN_NAMES.includes(currentUser);
        currentIsManager = (CONFIG.MANAGER_NAMES || []).includes(currentUser);
    }
    readIdentity();

    /** @type {(() => void)|null} */
    let openAboutLightbox = null;
    (function() {
        const about = initAboutLightbox({
            appLabel: 'Marylebone Roster — Admin',
            getUserName: () => currentUser || 'Unknown',
        });
        if (about) openAboutLightbox = about.open;

        // This LEAVES the page, so it asks the drawer's question; the banner is for moves within it.
        wireHeaderLogo(() => leaveAfterAsking(hasUnsavedChanges, () => { window.location.href = './'; }));
    })();

    // Managers pick members and see All staff exactly as the admin does, so they get the same tips.
    initTipsLightbox(CARD_TIPS, { getIsAdmin: () => currentIsAdmin || currentIsManager });

    // ── DOM ──
    const fieldMember  = /** @type {HTMLSelectElement} */ (document.getElementById('fieldMember'));
    const fieldDate    = /** @type {HTMLInputElement} */ (document.getElementById('fieldDate'));
    const prevWeekBtn  = document.getElementById('prevWeekBtn');
    const nextWeekBtn  = document.getElementById('nextWeekBtn');
    const weekGrid     = /** @type {HTMLElement} */ (document.getElementById('weekGrid'));
    const saveBtn      = /** @type {HTMLButtonElement} */ (document.getElementById('saveBtn'));
    const formFeedback = /** @type {HTMLElement} */ (document.getElementById('formFeedback'));
    // Clearing the line takes the week card's over-allowance question down too. Made before anything can report.
    const { showSuccess, showToast, showError, hideFeedback, holdLine } = createFeedback({
        doc: document, line: formFeedback, onHide: () => hideALConfirm('week'),
    });

    // FOUR HEIGHTS CSS CANNOT KNOW, written on <html>: the sticky week heading's (top scroll padding, so Shift+Tab
    // never lands a control under it — admin.css), the fixed Unsaved bar's (0 while hidden), the over-allowance
    // question's and the toast's (bottom scroll padding — admin-staged.css).
    if (typeof ResizeObserver === 'function') {
        const root = document.documentElement, heights = new Map([[document.querySelector('#change-shift .selectors'), '--week-head-h'],
            [document.getElementById('stagedBar'), '--staged-bar-h'], [document.getElementById('alConfirmBar'), '--al-confirm-h'], [document.getElementById('saveToast'), '--toast-h']]);
        const ro = new ResizeObserver(es => es.forEach(e => root.style.setProperty(/** @type {string} */ (heights.get(e.target)),
            `${e.borderBoxSize?.[0]?.blockSize ?? /** @type {HTMLElement} */ (e.target).offsetHeight}px`)));
        heights.forEach((_, el) => { if (el) ro.observe(el); });
    }
    watchScrollFade(document.querySelector('.col-side'));   // a short window scrolls the side column: the fade says so

    // Optgroups in CONFIG.GRADE_ORDER; unlisted roles go last.
    const _GRADE_ORDER = CONFIG.GRADE_ORDER;
    const roles = [...new Set(teamMembers.filter(m => !m.hidden).map(m => m.role))]
        .sort((a, b) => {
            const ia = _GRADE_ORDER.indexOf(a), ib = _GRADE_ORDER.indexOf(b);
            return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
        });

    /** @param {HTMLElement} select */
    function populateMemberDropdown(select) {
        roles.forEach(role => {
            const grp = document.createElement('optgroup');
            grp.label = role;
            teamMembers.filter(m => m.role === role && !m.hidden).forEach(m => {
                grp.appendChild(new Option(m.name, m.name));
            });
            select.appendChild(grp);
        });
    }

    populateMemberDropdown(fieldMember);

    /** Select `val`, or leave the select alone and return false when no option carries it (`.value` would empty it).
     *  @param {HTMLSelectElement} sel @param {string|undefined} val */
    function _setSelectValue(sel, val) {
        for (const o of sel.options) if (o.value === val) {
            o.selected = true;
            // Setting `selected` fires nothing, so the enhanced trigger would keep naming the previous person
            // (select-sheet-parity 8).
            sel.dispatchEvent(new Event('input', { bubbles: false }));
            return true;
        }
        return false;
    }

    /** Does the select offer this name? @param {HTMLSelectElement} sel @param {string} val */
    const _canSelect = (sel, val) => [...sel.options].some(o => o.value === val);

    // Restore the last-used member if still SELECTABLE, or the field would be blank. With nothing to restore the
    // first member is chosen HERE: WebKit does not skip the disabled placeholder.
    if (_dayAsked.date) lsDel(SELECTED_MEMBER);   // the reader's own day, whoever was last looked at (`applyPermissions`)
    const _savedMember = lsGet(SELECTED_MEMBER);
    const lastMember = (_savedMember && teamMembers.find(m => m.name === _savedMember && !m.hidden))
        ? _savedMember : null;
    if (lastMember) {
        _setSelectValue(fieldMember, lastMember);
        lsSet(SELECTED_MEMBER, lastMember);
    } else if (_savedMember) {
        lsDel(SELECTED_MEMBER);   // stale (hidden/left)
    }
    if (!fieldMember.value) _setSelectValue(fieldMember, Array.from(fieldMember.options).find(o => !o.disabled && o.value)?.value);

    // Today, or the Calendar's ?date=, which keeps the month the reader was viewing, or the one day it asks to change.
    const _urlDate = _dayAsked.date ?? new URLSearchParams(location.search).get('date');
    fieldDate.value = linkableDate(_urlDate) ? /** @type {string} */ (_urlDate) : formatISO(new Date());
    fieldDate.min = `${CONFIG.MIN_YEAR}-01-01`; fieldDate.max = `${CONFIG.MAX_YEAR}-12-31`;
    updateWeekNavLabel(fieldDate.value);

    // An explicit flag, not dataset.type: renderWeekGrid() pre-fills rows from existing overrides, which are not
    // unsaved changes.
    let userMadeChanges = false;

    /** Edited AND something still staged: derived, because loads and deletes keep staged rows on screen. */
    function hasUnsavedChanges() { return userMadeChanges && _hasStagedEdits(); }

    /** Call on any user interaction with the grid. */
    function markChanged() {
        userMadeChanges = true;
        // A showing over-allowance bar holds a batch that predates this edit; "Save anyway" would write that and lose
        // this.
        hideALConfirm('week');
    }

    // A drawer link asks in the page, since a phone never shows the browser's own prompt.
    warnOnUnload(hasUnsavedChanges);
    askBeforeLeavingByLink(hasUnsavedChanges);

    // The move waiting on the banner's answer.
    /** @type {Function|null} */
    let _pendingNavigate = null;
    // Where focus returns when the banner is dismissed.
    /** @type {Element|null} */
    let _bannerReturnFocus = null;
    /** The ONE reader of the banner's open state (the bar's Escape asks it too). */
    const bannerOpen = () => document.getElementById('unsavedBanner')?.style.display === 'flex';
    /** Close the banner and make the move it was asked about: Discard's answer, and a save's that landed under it. */
    let _moveOn = () => {};

    (function initUnsavedBanner() {
        const banner      = document.getElementById('unsavedBanner');
        const discardBtn  = document.getElementById('unsavedDiscardBtn');
        const keepBtn     = document.getElementById('unsavedKeepBtn');
        if (!banner || !discardBtn || !keepBtn) return;
        // Every banner question is a move WITHIN the page, so it is `DISCARD_QUESTION`; leaving asks
        // `LEAVE_QUESTION`.
        banner.setAttribute('aria-label', DISCARD_QUESTION.title);
        const bannerMsg = document.getElementById('unsavedBannerMsg');
        if (bannerMsg) bannerMsg.textContent = `${DISCARD_QUESTION.title} ${DISCARD_QUESTION.message}`;
        discardBtn.textContent = DISCARD_QUESTION.confirmLabel;
        keepBtn.textContent = DISCARD_QUESTION.cancelLabel;

        _moveOn = () => {
            banner.style.display = 'none';
            // Focus goes back to the control that asked, unless the new view took it.
            const asker = /** @type {HTMLElement|null} */ (_bannerReturnFocus);
            _bannerReturnFocus = null;
            // A hidden button can stay the active element until the next style pass, so inside the banner is lost
            // too.
            const lost = () => !document.activeElement || document.activeElement === document.body || banner.contains(document.activeElement);
            const refocus = () => { if (asker?.isConnected && lost()) asker.focus({ preventScroll: true }); };
            userMadeChanges = false;
            // Or "Save anyway" writes the batch just discarded.
            hideALConfirm('week');
            dropRefusals('formFeedback');
            if (_pendingNavigate) { const fn = _pendingNavigate; _pendingNavigate = null; Promise.resolve(fn()).finally(refocus); }
            else refocus();
        };
        discardBtn.addEventListener('click', () => _moveOn());
        keepBtn.addEventListener('click', () => {
            banner.style.display = 'none';
            _pendingNavigate = null;
            /** @type {HTMLElement|null} */ (_bannerReturnFocus)?.focus?.();
            _bannerReturnFocus = null;
        });
        // Escape is "Keep editing", unless a dialog over the banner owns it.
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && bannerOpen() && !document.body.classList.contains('lb-open')) keepBtn.click();
        });
    })();

    /**
     * With unsaved changes, show the banner and keep `onConfirm` for a discard; otherwise proceed now.
     * @param {Function} onConfirm
     * @returns {boolean} true = proceed now, false = wait for banner response
     */
    function confirmNavigate(onConfirm) {
        if (!hasUnsavedChanges()) return true;
        const banner = document.getElementById('unsavedBanner');
        if (banner) {
            _pendingNavigate = onConfirm || null;
            // Focus moves into it so keyboard and screen-reader users land on the decision. Remember the FIRST asker,
            // not the banner's own button.
            if (!bannerOpen()) _bannerReturnFocus = document.activeElement;
            banner.style.display = 'flex';
            document.getElementById('unsavedKeepBtn')?.focus();
        }
        return false;
    }

    /** Move the selected week, asking first about unsaved changes. @param {number} delta positive = forward */
    function shiftWeek(delta) {
        // Only within the configured years; a week at their edge lands on its day inside them.
        if (!weekStepTarget(fieldDate.value, delta * 7)) return;
        const go = () => {
            const target = weekStepTarget(fieldDate.value, delta * 7);   // asked again: the question may have waited
            if (!target) return;
            fieldDate.value = target;
            lastFieldDate = fieldDate.value;
            renderWeekGrid();
            // A December to January jump must not leave last year's figures showing.
            refreshLeaveViews();
        };
        if (confirmNavigate(go)) go();
    }

    // The week label opens the app's own date picker. The input stays the value holder: the picker dispatches
    // `change`, so the unsaved-changes guard below still gets its say.
    /** @type {HTMLElement} */ (document.getElementById('weekNavLabel'))
        // This grid's week runs Sunday to Saturday, so the picker's does too.
        .addEventListener('click', () => openDatePicker(fieldDate, { title: 'Jump to a week', week: true }));

    /** A date inside the week on screen moves the date, not the week: the rows are the same, so nothing staged is
     *  asked about or redrawn away. Not while a save sends: its redraw is for the date Save was pressed on.
     *  @param {string} iso @returns {boolean} true when that was all there was to do */
    function moveWithinWeek(iso) {
        if (isSaveInFlight() || !sameWeek(iso, lastFieldDate)) return false;
        fieldDate.value = iso; lastFieldDate = iso;
        updateWeekNavLabel(iso);   // the arrows' limits follow the date
        refreshLeaveViews();   // a week over New Year: the banner's year follows the date
        return true;
    }

    /** @type {HTMLElement} */ (document.getElementById('thisWeekBtn')).addEventListener('click', () => {
        if (moveWithinWeek(formatISO(new Date()))) return;
        const go = () => {
            fieldDate.value = formatISO(new Date()); lastFieldDate = fieldDate.value; renderWeekGrid();
            refreshLeaveViews();
        };
        if (confirmNavigate(go)) go();
    });

    // The gesture is admin-week-swipe.js; what a week change MEANS stays here.
    initAdminWeekSwipe({
        weekGrid: /** @type {HTMLElement} */ (weekGrid),
        fieldDate: /** @type {HTMLInputElement} */ (fieldDate),
        prevWeekBtn: /** @type {HTMLElement} */ (prevWeekBtn),
        nextWeekBtn: /** @type {HTMLElement} */ (nextWeekBtn),
        canNavigate: () => !hasUnsavedChanges() && !!fieldMember.value && !!fieldDate.value,
        onWeekCommitted: (iso) => {
            lastFieldDate = iso;
            updateWeekNavLabel(iso);
            refreshLeaveViews();
            userMadeChanges = false;
        },
        onSettled: (redrawn) => { if (redrawn) renderWeekGrid(); resetBulkPills(); updateSaveBtn(); },
        shiftWeek,
    });

    // ABOVE the closures and the fieldMember change handler that read them, which can fire before initALSection() /
    // initSickSection() have run. Do not move them into those functions (admin.md).
    const alMember   = /** @type {HTMLSelectElement} */ (document.getElementById('alMember'));
    const sickMember = /** @type {HTMLSelectElement} */ (document.getElementById('sickMember'));

    /** The year the AL range picker is SHOWING, null until it crosses a year (admin-al-year.js). */
    let alPickerViewYear = /** @type {number|null} */ (null);

    /** What the page knows of the clerks' allowances (admin-override-store.js), for every card that asks. */
    const allowance = { state: allowanceFiguresState, held: allowanceFiguresHeld, whenReady: () => whenAllowanceFigures() };

    // Which year a January leave day comes out of. Built BEFORE `updateALBanner`, which reads it.
    const _leaveYearPanel = initLeaveYearPanel({
        getMember: () => teamMembers.find(m => m.name === alMember.value) ?? null,
        hasAuthority: hasOverrideAuthorityFor, getOverrides: getAllOverrides,
        save: (args) => sendAlone(() => setLeaveYear({ ...args, changedBy: currentUser ?? '' })),
        onSaved: () => refreshLeaveViews(),
        // A move into the earlier year uses the clerks' figures, never the code's (admin-leave-year.js).
        allowance,
    });

    const _alBanner = createAlBanner({
        doc: document,
        getMemberName: () => (alMember ? alMember.value : null),
        memberFor: (name) => teamMembers.find(m => m.name === name),
        getShiftDate: () => fieldDate.value,
        getPickerViewYear: () => alPickerViewYear,
        hasAuthority: hasOverrideAuthorityFor, getOverrides: getAllOverrides,
        leaveYearPanel: _leaveYearPanel,
        allowance: { ...allowance, sheetLine: allowanceSheetLine },
    });
    function updateALBanner() { _alBanner.update(); }

    /** Whose days they are to the reader, asked live, as `_syncMemberFor`. @returns {'their'|'your'} */
    const whose = () => (currentIsAdmin || currentIsManager ? 'their' : 'your');

    // One press of Save (admin-week-save-flow.js). The bar is read when a save asks: it is built further down.
    saveBtn.addEventListener('click', createWeekSave({ doc: document, weekGrid, fieldMember, showError, hideFeedback,
        askOverAllowance: (o) => _confirmBar.show(o),
        // Only the master admin: never a manager, nor another admin (owner decision). Read at the press: an in-place
        // sign-in sets who it is late.
        mayOverride: () => currentIsAdmin && currentUser === CONFIG.MASTER_ADMIN,
        askOverride: (o) => _confirmBar.show({ ...o, owner: 'week', yes: 'Override and save' }),
        whose }));

    // The staged bar duplicates Save and Discard at the foot, so nobody scrolls up.
    document.getElementById('stagedSaveBtn')?.addEventListener('click', () => saveBtn.click());
    document.getElementById('stagedDiscardBtn')?.addEventListener('click', () => {
        userMadeChanges = false;
        // "Save anyway" after a discard must not write the batch back.
        hideALConfirm('week');
        dropRefusals('formFeedback');
        // The bar is about to go under the pressed button: focus goes to the week's date button, not to a receipt
        // about the work just thrown away.
        /** @type {HTMLElement|null} */ (document.getElementById('weekNavLabel'))?.focus({ preventScroll: true });
        renderWeekGrid();
    });

    /** Fill (or hide) one card's "Recording for <name>" row — managers and admin only (admin.md says why). It reads
     *  the LIVE role: an in-place sign-in assigns it after this module loaded signed out.
     *  @param {string} rowId the .card-member-for row @param {string} nameId the .cmf-name span inside it */
    function _syncMemberFor(rowId, nameId) {
        const row  = document.getElementById(rowId);
        const name = document.getElementById(nameId);
        if (!row || !name) return;
        const who = (currentIsAdmin || currentIsManager) ? fieldMember.value : '';
        name.textContent = who;
        row.hidden = !who;
    }
    function syncMemberDisplay()     { _syncMemberFor('alMemberFor', 'alMemberForName'); }
    function syncSickMemberDisplay() { _syncMemberFor('sickMemberFor', 'sickMemberForName'); }

    // Assigned further down. Called on a member change so neither preview keeps naming the previous person.
    /** @type {(() => void) | null} */ let _refreshAlPreview   = null;
    /** @type {(() => void) | null} */ let _refreshSickPreview = null;

    /** EVERYTHING THAT SHOWS THIS MEMBER'S LEAVE AND ABSENCE, redrawn together. Every path that changes the record,
     *  the member or the week calls THIS: lists typed at each site drift. */
    function refreshLeaveViews() {
        updateALBanner(); updateALBookedBox(); updateSickBookedBox();
        _refreshAlPreview?.(); _refreshSickPreview?.();
        // A question already up was asked on the records as they WERE (owner decision: ask again).
        _confirmBar.recheck();
    }

    /** A REFUSAL GOES WITH WHAT WAS REFUSED, the days let go of or the person, whom it does not name; a receipt names its
     *  person, so it stays. @param {...string} ids the lines to clear; none, every card's */
    function dropRefusals(...ids) {
        for (const id of ids.length ? ids : ['formFeedback', 'alFeedback', 'sickFeedback', 'listFeedback']) {
            const el = document.getElementById(id);
            if (el?.classList.contains('error')) { el.classList.remove('error'); el.textContent = ''; }
        }
    }

    let lastFieldMember = fieldMember.value;
    /** Point the AL and Absence cards, banner, lists and previews at `name` (fieldMember and fieldDate already set).
     *  ONE list for every path that switches member: one missed step and the booked box's ✕ could delete the previous
     *  member's periods. @param {string} name */
    function _followMember(name) {
        if (name !== lastFieldMember) { _bookedPeriods.resetPinned(); _landing.drop(); dropRefusals(); }   // a year, a landing or a refusal, for someone else
        lastFieldMember = name;
        lsSet(SELECTED_MEMBER, name);
        _setSelectValue(alMember, name);
        _setSelectValue(sickMember, name);
        syncMemberDisplay();
        syncSickMemberDisplay();
        refreshLeaveViews();   // an already-picked range must not keep naming the previous member
        // The bar was for the PREVIOUS view: "Save anyway" must not book the new member unchecked.
        hideALConfirm();
    }
    fieldMember.addEventListener('change', () => {
        const chosen   = fieldMember.value;
        const previous = lastFieldMember;
        const go = () => {
            // The select was reverted to `previous` below while the banner waited.
            _setSelectValue(fieldMember, chosen);
            _followMember(chosen);
            resetTableMemberFilter(); // also calls renderTable internally
            renderWeekGrid();
            // Their overrides may never have been read, so the week says "loading": an empty week would be a false
            // claim. A no-op for a member already covered.
            ensureMemberLoaded(chosen).catch(() => { /* the load path renders its own retry */ });
        };
        if (confirmNavigate(go)) { go(); return; }
        // The dropdown shows the confirmed member while the banner waits.
        _setSelectValue(fieldMember, previous);
    });
    let lastFieldDate = fieldDate.value;
    fieldDate.addEventListener('change', () => {
        const newVal = fieldDate.value;
        if (moveWithinWeek(newVal)) return;
        const go = () => {
            fieldDate.value = newVal;
            lastFieldDate = newVal;
            renderWeekGrid();
            refreshLeaveViews();
        };
        if (confirmNavigate(go)) { go(); return; }
        // The date too, while the banner waits.
        fieldDate.value = lastFieldDate;
    });


    /** A Saved Changes ✏️: show that member and date in the week grid. @param {MouseEvent} e */
    function handleEdit(e) {
        const btn        = /** @type {HTMLElement} */ (/** @type {Element} */ (e.target).closest('.btn-edit'));
        if (!btn) return;
        const memberName = btn.dataset.member || '';
        const date       = btn.dataset.date || '';
        // A hidden member is not in the dropdown; going on would edit whoever IS selected. REFUSED BEFORE THE UNSAVED
        // CHANGES ARE ASKED ABOUT: a Discard given for a move that is then refused leaves the rows staged and unguarded.
        if (!_canSelect(fieldMember, memberName)) {
            // The staff list is in the code, so only the master admin can put a member back on it; no other admin.
            showError(`${memberName} isn’t on the roster any more, so this change can’t be edited here. Delete it in Saved Changes, or ${currentUser === CONFIG.MASTER_ADMIN ? 'put them back on the roster first' : `ask ${CONFIG.MASTER_ADMIN} to put them back on the roster`}.`);
            return;
        }
        const go = () => {
            _setSelectValue(fieldMember, memberName);
            fieldDate.value   = date;
            lastFieldDate     = date;
            // `_setSelectValue` fires no 'change', so without this the next booking records against the previous
            // member.
            _followMember(memberName);
            renderWeekGrid();
            // The row may come from a capped All-staff read, which covers nobody.
            ensureMemberLoaded(memberName).catch(() => { /* the load path renders its own retry */ });
            /** @type {HTMLElement} */ (document.querySelector('.card')).scrollIntoView({ behavior: scrollMotion(), block: 'start' });
        };
        if (confirmNavigate(go)) go();
    }

    /**
     * Point Change a Shift at the days an AL or absence save wrote, or the save looks as if it failed.
     * @param {string} memberName
     * @param {string} date any date within the week to show
     */
    function showInChangeAShift(memberName, date) {
        const go = () => {
            _setSelectValue(fieldMember, memberName);
            fieldDate.value   = date;
            lastFieldDate     = date;
            _followMember(memberName);
            // Move the Saved Changes month filter, or the new days are filtered out. A month with no option yet is
            // "All months". Announced (select-sheet-parity 8).
            const monthFilter = /** @type {HTMLSelectElement} */ (document.getElementById('overridesMonthFilter'));
            if (monthFilter) { monthFilter.value = date.substring(0, 7); monthFilter.dispatchEvent(new Event('input', { bubbles: false })); }
            renderTable();
            renderWeekGrid();
            ensureMemberLoaded(memberName).catch(() => { /* the load path renders its own retry */ });
            userMadeChanges = false;
        };
        // Asks about UNSAVED edits as every navigation does: the booking is saved, and this governs only the jump. NOT OVER A
        // QUESTION ALREADY UP, or Discard goes to this booking's week and not to the one asked for.
        if (bannerOpen()) return;
        if (confirmNavigate(go)) go();
    }


    const _confirmBar = createConfirmBar({
        bar:           /** @type {HTMLElement} */ (document.getElementById('alConfirmBar')),
        msgEl:         /** @type {HTMLElement} */ (document.getElementById('alConfirmMsg')),
        subEl:         /** @type {HTMLElement} */ (document.getElementById('alConfirmSub')),
        saveAnywayBtn: /** @type {HTMLButtonElement} */ (document.getElementById('alConfirmSaveBtn')),
        cancelBtn:     /** @type {HTMLElement} */ (document.getElementById('alConfirmCancelBtn')),
        activeElement: () => document.activeElement, body: document.body,
        fallbackOpener: (owner) => document.getElementById({ week: 'saveBtn', al: 'alSaveBtn', sick: 'sickSaveBtn', saved: 'listFeedback' }[owner]),
        beforeShow:    holdLine,   // an earlier success line's fade must not take the question down
        isSaveInFlight, onBusy: showError,
        saveBatch:     executeSave,
        // Staged rows govern Save: the bar is the AL card's too.
        afterCancel:   () => { saveBtn.textContent = 'Save changes'; updateSaveBtn(); },
        // Escape is Cancel, unless a dialog, drawer or sheet above the bar owns it, or the unsaved banner does.
        keyTarget:     document,
        escapeTakenElsewhere: () => document.body.classList.contains('lb-open')
            || bannerOpen(),
        // Where the keyboard goes after the week's save when its Save is disabled.
        receipt:       () => document.getElementById('formFeedback'),
    });

    /** The over-allowance bar as one card asks it (admin-confirm-bar.js → `show`). @param {'al'|'sick'|'saved'} owner
     *  @returns {(q: { msg: string, sub: string, yes?: string, resume: () => void, recheck: () => ({ headline: string, detail: string }|null) }) => void} */
    const askAs = (owner) => (q) => _confirmBar.show({ ...q, owner });
    /** A range card's success is the bottom toast ONLY (owner decision): Change a Shift's line would replace its
     *  receipt, and its fade take the week's question down. */
    const rangeSuccess = (/** @type {string} */ m) => showToast('✓ ' + m);
    // The clerks' allowances landing (or failing) late: ask a question already up again.
    onAllowanceFiguresSettled(() => _confirmBar.recheck());
    /** Take the question down; given a card, only that card's. @param {'week'|'al'|'sick'|'saved'} [onlyFor] */
    function hideALConfirm(onlyFor) { _confirmBar.hide(onlyFor); }

    // The TWO dropdowns that open the app's sheet. `alMember` and `sickMember` must never join: they are `hidden`
    // value holders, and a second picker would move what the SAVE reads under another person's name
    // (select-sheet-parity refuses a hidden id).
    initSelectSheets([
        { id: 'fieldMember',          title: 'Whose week are you changing?', things: ['person', 'people'], searchLabel: 'Search names' },
        { id: 'overridesMonthFilter', title: 'Show which month?', subtitle: 'The list below shows only that month.' },
    ], { createLightbox });

    const undo = createUndo({
        doc: document, members: teamMembers, getOverrides: getAllOverrides, by: () => currentUser,
        send: (write) => sendAlone(() => withSlowSaveNotice(writeWithClaimRetry(write), { held: false })),
        afterWrite: () => { renderTable(); refreshLeaveViews(); }, syncWeek: syncWeekAfterOwnWrite, mayImport: () => currentIsAdmin, toast: showToast,
    });
    const offerUndo = (/** @type {string} */ line, /** @type {import('./admin-undo.js').Landed|undefined} */ landed, /** @type {string} */ said) => undo.offer(document.getElementById(line), landed, said);

    _refreshAlPreview = initALSection({
        alMember,
        syncMemberDisplay,
        populateMemberDropdown, whose,
        updateALBanner, updateALBookedBox, refreshLeaveViews, showBooked: (days) => _bookedPeriods.showBooked('alBookedBox', days),
        // ONLY the AL picker: the Absence card has no per-year figure.
        setALPickerYear: (/** @type {number} */ y) => { alPickerViewYear = y; },
        getCurrentUser: () => currentUser, showALConfirm: askAs('al'), hideALConfirm: () => hideALConfirm('al'), showInChangeAShift,
        showSuccess: rangeSuccess, offerUndo, allowance,
    })?.updateAlPreview ?? null;

    _refreshSickPreview = initSickSection({
        sickMember,
        syncSickMemberDisplay, populateMemberDropdown, whose,
        updateSickBookedBox, refreshLeaveViews, showBooked: (days) => _bookedPeriods.showBooked('sickBookedBox', days),
        getCurrentUser: () => currentUser, showInChangeAShift,
        showSuccess: rangeSuccess, offerUndo,
        // An absence can take back a day in lieu, so this card asks too.
        showALConfirm: askAs('sick'),
        hideALConfirm: () => hideALConfirm('sick'),
        allowance,
    })?.updateSickPreview ?? null;


    const deletePeriodOverrides = createPeriodDelete({
        getOverrides: getAllOverrides, members: teamMembers, isRestGap, isRead: hasOverrideAuthorityFor,
        allowance,
        showConfirm: (q) => _confirmBar.show(q),
        sessionReady, signedIn: () => !!auth.currentUser,
        commit: (shown) => sendAlone(() => withSlowSaveNotice(writeWithClaimRetry(() => deleteIfUnchanged(shown)), { held: false })),
        landDelete: (ids, draw) => landWrite([], ids, draw),
        afterDelete: () => { renderTable(); refreshLeaveViews(); },
        syncWeek: syncWeekAfterOwnWrite,
        showToast, offerUndo: undo.offer,
    });

    const _bookedPeriods = createBookedPeriods({
        doc: document,
        // THE WINNER MAP, not a filter over every document: which doc owns the date first, then what it is
        // (al-entitlement.js).
        getEntries: (memberName, type) => winningEntriesOfType(getAllOverrides(), memberName, type),
        hasAuthority: hasOverrideAuthorityFor,
        memberFor:    name => teamMembers.find(m => m.name === name),
        // `consumesEntitlement` reads `replacedType` off it: without it a swapped-in working day reads as a rest day.
        memberDateMap: buildMemberDateMap,
        onDelete:     deletePeriodOverrides,
        onRendered:   boxId => _landing.settle(boxId),
    });

    // The Calendar's panels link here for one year; never "sick" in an address bar.
    const _linked = new URLSearchParams(location.search);
    for (const [q, box] of [['alYear', 'alBookedBox'], ['absenceYear', 'sickBookedBox']]) { if (/^\d{4}$/.test(_linked.get(q) ?? '')) _bookedPeriods.pin(box, String(_linked.get(q))); }

    function updateSickBookedBox() {
        _bookedPeriods.render({
            type:       'sick',
            memberName: sickMember.value,
            boxId:      'sickBookedBox',
            bodyId:     'sickBookedBody',
            countFn:    n => `${n} day${n !== 1 ? 's' : ''}`,
            countClass: 'sick-period-count',
            feedbackId: 'sickFeedback',
        });
        if (hasOverrideAuthorityFor(sickMember.value) && document.getElementById('sickBookedBox')?.hidden) _landing.drop('sickBookedBox');   // as the AL list's, below
    }

    initCardCollapse('sickBookedToggle', 'sickBookedBody', 'sickBookedChevron');


    function applyPermissions() {
        if (currentIsAdmin || currentIsManager) {
            // Nobody saved to come back to (a sign-in clears the last person's pick — session.js → `saveSession`): open
            // on themselves, never on the first name in the list or the one the last person left here. A MANAGER HAS NO
            // LINE OF THEIR OWN TO OPEN ON, so nobody is chosen: the first name in the list, ready to edit, is how a change
            // lands on the wrong person. The other two cards follow (`initAuthorised`).
            if (!lsGet(SELECTED_MEMBER) && !_setSelectValue(fieldMember, currentUser ?? undefined)) _setSelectValue(fieldMember, '');
            return;
        }

        // Lock every member selector to their own name; the class stands the sticky member bar down (admin.css).
        document.body.classList.add('member-locked');
        const _memberSelectable = _setSelectValue(fieldMember, currentUser);
        if (!_memberSelectable) {
            // A leaver whose session is still valid. The disabled selects would stay on the FIRST member and every
            // booking would target the WRONG person: clear them, so every write path stops, and say why.
            fieldMember.selectedIndex = -1;
            alMember.selectedIndex = -1;
            sickMember.selectedIndex = -1;
            fieldMember.disabled = alMember.disabled = sickMember.disabled = true;
            // Said once, in the week grid (NOT_ON_ROSTER_LINE, admin-week-editor.js); each card here only says it is not for this account.
            document.querySelectorAll('#alToggleHeader .hint, #sickToggleHeader .hint, #overridesToggleHeader .hint')
                .forEach(el => { el.textContent = 'Not available for this account'; });
            console.warn(`[Admin] Signed-in member "${currentUser}" is not a selectable roster member (hidden/leaver) — booking selectors blocked.`);
            return;
        }
        fieldMember.disabled  = true;
        syncMemberDisplay();
        _setSelectValue(alMember, currentUser);
        alMember.disabled     = true;
        _setSelectValue(sickMember, currentUser);
        sickMember.disabled   = true;
        // The select is disabled, so no change event re-syncs it.
        syncSickMemberDisplay();
        lsSet(SELECTED_MEMBER, currentUser);

        const sickHint = document.querySelector('#sickToggleHeader .hint');
        const savedHint = document.querySelector('#overridesToggleHeader .hint');
        // First person for self-service users. NO AL hint: admin.html's own is audience-neutral (al-copy-parity).
        if (sickHint)  sickHint.textContent = 'Tell the absence line or your manager first — colleagues see the day, never why';
        if (savedHint) savedHint.textContent = 'Days changed from your base roster — ✎ edit, ✕ delete';

        // Nothing auto-opens: an auto-open must never be a SECOND writer of a collapse state. DECISIONS.md → "Admin
        // task navigator".
    }

    function updateALBookedBox() {
        const alFrom = /** @type {HTMLInputElement|null} */ (document.getElementById('alFrom'));
        _bookedPeriods.render({
            type:       'annual_leave',
            memberName: alMember.value,
            boxId:      'alBookedBox',
            bodyId:     'alBookedBody',
            // The banner's own rule, so the two cannot disagree about a day.
            consumes:   consumesEntitlement,
            // A Spare day past its week's four is still LISTED: the member is off.
            listed:     costsWithoutSpareCap,
            // On record here, never counted (christmas-leave.js).
            christmas:  christmasLeaveByYear({ member: teamMembers.find(m => m.name === alMember.value),
                                               overrides: getAllOverrides(), thisYear: new Date().getFullYear() }),
            christmasFor: year => christmasLeaveDates({ member: teamMembers.find(m => m.name === alMember.value), year, overrides: getAllOverrides() }),
            // Not "3 days AL": the title says so, and it keeps the row on ONE line at 375px.
            countFn:    n => `${n} day${n !== 1 ? 's' : ''}`,
            countClass: 'al-period-count',
            feedbackId: 'alFeedback',
            // The banner's year (admin-al-year.js); a tapped chip outranks it.
            preferredYear: alFigureYear({ pickedFrom: alFrom?.value, pickerViewYear: alPickerViewYear,
                                          shiftDate: fieldDate.value, today: new Date() }),
        });
        // Records READ and the box still hidden: a deep link has nothing to land on (admin-deep-link.js).
        if (hasOverrideAuthorityFor(alMember.value) && document.getElementById('alBookedBox')?.hidden) _landing.drop('alBookedBox');
    }

    initCardCollapse('alBookedToggle',      'alBookedBody',   'alBookedChevron');

    initCardCollapse('alToggleHeader',          'alBody',            'alChevron');
    initCardCollapse('sickToggleHeader',        'sickBody',          'sickChevron');
    initCardCollapse('overridesToggleHeader',   'overridesBody',     'overridesChevron');


    // Admin does not print: printing shows a "use the Calendar" notice (admin.css @media print).

    /** The page for a login it is not for: the role card, whether the page loaded for that login or it was made on
     *  this page's own sign-in card. @param {string|null} member */
    function refuseThisLogin(member) {
        currentUser = member;   // the drawer and About name whoever this page refused, not the nobody it loaded for
        // NOT FOR THIS LOGIN (owner decision): the role card says why and replaces the page, with the drawer and
        // About as a way out. Its session is the start-up's (`refusalKeepsSession`): `sessionReady` must not go
        // unfulfilled here.
        document.body.classList.add('auth-ready', 'role-unsupported');
        document.getElementById('adminRoleCard')?.classList.remove('hidden');
        wireNavPanel();
        markPageReady();
    }

    /**
     * The signed-in half of init — AUTH_AND_SESSIONS.md → "In-place sign-in". Runs exactly once per page life: on a
     * signed-in load, or from the start-up's continuation (page-start.js), which has already guarded the member's
     * Firebase session and run the forced set-password step.
     */
    function initAuthorised() {
        // On the in-place path the module loaded signed out.
        readIdentity();
        document.body.classList.add('auth-ready');
        // `.container` is hidden until `auth-ready`, so the content is on screen from here.
        markPageReady();
        applyPermissions();
        // A RESTORED member never fires the change handler. AFTER applyPermissions, which sets `alMember.disabled`,
        // or the LEAVER branch would show a colleague's name under "no longer on the roster".
        if (!alMember.disabled) {
            _setSelectValue(alMember, fieldMember.value);
            _setSelectValue(sickMember, fieldMember.value);
            syncMemberDisplay();
            syncSickMemberDisplay();
            // The previews rendered once at init, before this.
            _refreshAlPreview?.();
            _refreshSickPreview?.();
        }
        // Without this the first ✏️ reads as a switch and drops an `?alYear=` pin.
        lastFieldMember = fieldMember.value;
        // PILL_TYPES minus 'other', deliberately: its flavour is per-row, and a bulk Other ALWAYS fails at save. If
        // one is ever needed, build a bulk flavour chooser, never the bare pill.
        const _bulkPillsContainer = document.getElementById('bulkTypePills');
        if (_bulkPillsContainer) {
            _bulkPillsContainer.innerHTML = PILL_TYPES.filter(t => t !== 'other').map(t => typePillHtml(t)).join('');
        }
        // Unsaved week edits OUTLIVE THE PAGE: iOS discards a hidden page and a swipe back asks nothing
        // (unsaved-draft.js).
        const _draft = createDraftSlot({ page: 'admin', by: currentUser ?? '', usable: (d) => Array.isArray(d.rows) && d.rows.length > 0 });
        initOverrides({
            currentUser,
            currentIsAdmin,
            currentIsManager,
            showSuccess,
            showError,
            onAfterSave: () => {   // does NOT touch userMadeChanges: loads call this too
                // The previews too: a range already picked was drawn while this member's records were loading.
                refreshLeaveViews();
                _dayAsked.settle(weekGrid, { date: fieldDate.value, own: fieldMember.value === currentUser });
                if (hasUnsavedChanges()) return;
                _draft.forget();   // saved: the kept copy is not work any more
                // A move asked for while it was saving: there is nothing left to lose, so there is no question left.
                if (bannerOpen()) _moveOn();
            },
            markChanged, clearRefusal: hideFeedback,
            onEditRow: handleEdit,
            // a Saved Changes delete that lowers an allowance asks first
            showALConfirm: askAs('saved'), offerUndo, withdrawUndo: undo.withdraw,
        });
        // Each kept row carries the record it was DRAWN from (readWeekDraft), checked on Restore.
        keepDraftWhenHidden(hasUnsavedChanges, {
            keep: () => _draft.keep({ member: fieldMember.value, date: fieldDate.value }, keptWeekDraft(readWeekDraft(weekGrid), sendingDays(), fieldMember.value)),
            forget: () => _draft.forget(),
        });
        /** Offered once the draft's member has loaded, to somebody who may still edit them. Restore shows that member
         *  and week and puts back each row whose saved record has not changed since. */
        const _offerDraft = async () => {
            const d = _draft.peek(), member = String(d?.scope.member ?? ''), date = String(d?.scope.date ?? '');
            if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !_canSelect(fieldMember, member)
                || !(currentIsAdmin || currentIsManager || member === currentUser)) return;
            await ensureMemberLoaded(member).catch((e) => console.warn('[Admin] Draft offer: the member did not load:', e));
            if (!hasOverrideAuthorityFor(member)) return;   // kept for a later load
            const onDay = buildMemberDateMap(member);   // a row whose save has since LANDED is not offered back (unsaved-draft.js rule 6)
            await _draft.offer({ ask: confirmDialog, unsaved: (kept) => unsavedWeekDraft(kept.data, (d) => onDay.get(d), (id) => getAllOverrides().some(o => o.id === id)), apply: async (kept) => {
                showInChangeAShift(member, date);
                await ensureMemberLoaded(member).catch((e) => console.warn('[Admin] Draft restore: the member did not load:', e));
                // ONLY ON ITS OWN MEMBER AND WEEK. With changes staged here the jump stops at the banner, and the
                // rows would go onto the member on screen. Not put back, the slot keeps it.
                if (fieldMember.value !== member || fieldDate.value !== date) {
                    showError(hasUnsavedChanges()
                        ? 'Your unsaved changes weren’t put back, because this week has changes of its own. Save or discard them, and yours will be offered again the next time you open Admin.'
                        : 'Your unsaved changes weren’t put back, because a different member or week is on screen. They’ll be offered again the next time you open Admin.');
                    return false;
                }
                const heldNow = buildMemberDateMap(member);   // what each day holds NOW, after the load above
                const { put, left } = applyWeekDraft(weekGrid, kept.data.rows, (d) => heldNow.get(d));
                if (put) markChanged();
                updateSaveBtn();
                (put ? showSuccess : showError)(weekRestoredLine(put, left.map(formatDisplay)));
            } });
        };
        // Loads the SELECTED MEMBER only. Drawn FIRST, so the week says "Loading…" while it reads.
        renderWeekGrid();
        loadOverrides().then(_offerDraft).catch((err) => console.error('[Admin] The unsaved-changes offer failed:', err))
            .finally(() => { showLeaveNotice({ member: currentUser, dayAsked: _dayAsked.date, openLeaveCard: () => {
                // It asks about the reader's OWN leave; an admin's card opens on whoever they last chose.
                if (currentUser && fieldMember.value !== currentUser) showInChangeAShift(currentUser, fieldDate.value);
                _landOn('#book-annual-leave');
            } }); });   // last
        // An installed app stays open for days, and a station PC past midnight. Back after five minutes away, or on a new
        // day, with nothing staged or sending, the week is read again.
        const readAgain = () => { if (!_busy()) loadOverrides(); };
        onReturnToPage(5 * 60_000, readAgain);
        onNewDay(readAgain);

        // Where a hash lands is admin-deep-link.js's decision; this only opens and scrolls, through the one opener
        // that keeps `aria-expanded` in step.
        const _landOn = (/** @type {string} */ hash) => {
            const link = resolveDeepLink(hash, document);
            for (const f of link?.folds ?? []) openCollapsibleCard(f.body, f.chevron);
            if (link) _landing.arrive(link);
        };
        _landOn(location.hash);
        // On both paths, so the drawer renders once with the signed-in identity.
        wireNavPanel();
    }

    // An update reload waits for unsaved changes and for writes still on their way; both are asked again at that
    // moment. A save READS before it writes, so its own lock is asked as well as the writes.
    const _sending = () => isSaveInFlight() || writesInFlight() > 0;
    const _busy = () => hasUnsavedChanges() || isSaveInFlight() || writesInFlight() > 0;
    // An Undo still on offer holds an update too: the reload would take it away unseen. It is not work to be asked about, so a tap does not.
    const _undoWaiting = () => !!document.querySelector('#saveToast.visible.has-act');
    registerServiceWorker({ beforeReload: () => reloadWhenNotBusy(() => _busy() || _undoWaiting()), isBusy: _busy });   // a notification tap asks too

    function wireNavPanel() {
        initNavPanel({
        // Drawer Circular/Newsletter read waits for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: sessionReady,
            currentPage: 'admin',
            memberName:  currentUser,
            ...navGatesFor(currentUser),
            onLogoClick: () => openAboutLightbox?.(),
            // Asked BEFORE anything is released (page-session.js).
            beforeSignOut: askBeforeSignOut(hasUnsavedChanges, _sending),
            onSignOut:   () => signOutAndLeave(),
        });
        // The Calendar pill carries the week's date, so the Calendar opens on that month. Wired HERE and guarded per
        // element: a teardown injects a FRESH pill.
        const calPill = /** @type {HTMLElement|null} */ (document.querySelector('.nav-panel-pill--calendar'));
        if (calPill && !calPill.dataset.monthPersistWired) {
            calPill.dataset.monthPersistWired = '1';
            calPill.addEventListener('click', () => {
                if (fieldDate.value) calPill.setAttribute('href', `./?date=${fieldDate.value}`);
            });
        }
    }

    // The shared start-up (page-start.js), LAST, once everything above is wired. The policy is "any named user"; the
    // admin/manager split gates ACTIONS (applyPermissions). With no session nothing loads until a sign-in runs
    // initAuthorised() in place, and NOTHING may be awaited on that path (AUTH_AND_SESSIONS.md → "The login freeze").
    // Only an "Other Staff" login is refused (owner decision): no roster to record leave against.
    // Ctrl+P / ⌘P says what the printed note says, rather than previewing it (print-notice.js).
    refusePrintKey({ confirmDialog });
    startPage({ page: 'admin', label: 'Admin', about: ADMIN_SIGN_IN_ABOUT, refusalKeepsSession: true,
        run: initAuthorised,
        refuse: (_decision, { member }) => refuseThisLogin(member) });
}

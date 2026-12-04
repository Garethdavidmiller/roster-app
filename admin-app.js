// @ts-check
/**
 * admin-app.js — the coordinator for admin.html.
 *
 * Owns: sign-in and the session, the member bar and week navigation, the unsaved-changes guard, the
 *   over-limit bar, the AL banner's and the recorded-dates' wiring, the kept week draft, and initialising
 *   every card's module on load.
 * Does NOT own: the week grid (admin-week-editor.js) and its bulk bar (admin-bulk-bar.js), what one press of
 *   Save does (admin-week-save-flow.js), the allowance banner (admin-al-banner.js), what a save writes
 *   (admin-overrides.js), the AL and Absence cards (admin-al.js, admin-sick.js, admin-range-booking.js),
 *   pay maths, calendar display or roster data. The roster PDF review and staff account set-up are
 *   Operations' (operations-app.js), not on this page.
 * Edit here for: login, page wiring. Not here: the grid, the Save press, a save's write, shared CSS.
 */

import { CONFIG, teamMembers, MONTH_ABB, formatISO, isSunday, parseISODate } from './roster-data.js';
import { addDays, isRestGap, fmtPeriodDate, fmtPeriodRange, receiptListNode } from './admin-period-dates.js';
import { auth, writeWithClaimRetry } from './firebase-client.js';
import { askBeforeSignOut, askBeforeLeavingByDrawer, signOutAndLeave, warnOnUnload, keepDraftWhenHidden, onReturnToPage, leaveAfterAsking, DISCARD_QUESTION } from './page-session.js';
import { startPage } from './page-start.js';
import { createDraftSlot, weekRestoredLine } from './unsaved-draft.js';
import { getSession, clearSession, sessionReady, reconcileExpiredIdentity } from './session.js';
import { navGatesFor } from './auth-policy.js';
import { deleteIfUnchanged, allowanceFiguresState, allowanceFiguresHeld, whenAllowanceFigures, onAllowanceFiguresSettled } from './admin-override-store.js';
import { allowanceSheetLine } from './al-allowance-state.js';
import { PILL_TYPES, getAllOverrides, buildMemberDateMap, removeFromCache, initOverrides, loadOverrides, renderWeekGrid, updateWeekNavLabel, renderTable, executeSave, formatDisplay, resetBulkPills, updateSaveBtn, resetTableMemberFilter, _hasStagedEdits, isSaveInFlight, hasOverrideAuthorityFor, ensureMemberLoaded, sendingDays, NOT_ON_ROSTER_LINE } from './admin-overrides.js';
import { readWeekDraft, applyWeekDraft, unsavedWeekDraft, keptWeekDraft } from './admin-week-row-state.js';
import { typePillHtml } from './admin-shift-types.js';
import { syncWeekAfterOwnWrite } from './admin-own-write.js';
import { weekStepAllowed, linkableDate, sameWeek } from './admin-shift-rules.js';
import { initLeaveYearPanel } from './admin-leave-year.js';
import { setLeaveYear } from './admin-leave-year-save.js';
import { initALSection, triggerConfirmedALSave } from './admin-al.js';
import { createConfirmBar } from './admin-confirm-bar.js';
import { initSickSection } from './admin-sick.js';
import { initSelectSheets } from './select-sheet.js';
import { openDatePicker } from './date-picker.js';

import { lsGet, lsSet, lsDel } from './ls.js';
import { SELECTED_MEMBER } from './storage-keys.js';
import { initNavPanel } from './nav-panel.js';
import { initCardCollapse, createLightbox, confirmDialog, watchScrollFade } from './overlay.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { CARD_TIPS } from './admin-tips.js';
import { mergeBookedPeriods } from './override-utils.js';
import { consumesEntitlement, costsWithoutSpareCap, winningEntriesOfType } from './al-entitlement.js';
import { christmasLeaveByYear, christmasLeaveDates } from './christmas-leave.js';
import { createWeekSave } from './admin-week-save-flow.js';
import { createBookedPeriods } from './admin-booked-periods.js';
import { createPeriodDelete } from './admin-period-delete.js';
import { alFigureYear } from './admin-al-year.js';
import { createAlBanner } from './admin-al-banner.js';
import { registerServiceWorker, reloadWhenNotBusy } from './sw-register.js';
import { markPageReady } from './perf-reporter.js';


import { setStatus } from './status-text.js';
import { initAdminWeekSwipe } from './admin-week-swipe.js';
import { resolveDeepLink, createDeepLinkLanding } from './admin-deep-link.js';
import { withSlowSaveNotice, writesInFlight } from './slow-save.js';

/**
 * Admin's sign-in card (login-overlay.js → `about`; owner, 11 Nov 2026): Pay's arrangement, with Pay's
 * own-name clause word for word. The footnote is a shared screen's way out: a sign-in here stays
 * until undone.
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
 * Open a collapsible card body from code, keeping the chevron's `aria-expanded` in step:
 * `initCardCollapse` syncs it only on a click, so a class-only `.open` would read "collapsed".
 * @param {Element|null} body    - the `.card-collapsible-body`
 * @param {Element|null} chevron - the `.collapse-chevron` control
 */
function openCollapsibleCard(body, chevron) {
    if (body) body.classList.add('open');
    if (chevron) {
        chevron.classList.add('open');
        chevron.setAttribute('aria-expanded', 'true');
    }
}


/**
 * The coordinator body. admin-boot.js calls init() once (CSP `script-src 'self'` blocks an inline
 * module call), so a test can `import { init }` without it wiring listeners or touching the DOM. The
 * in-place sign-in calls the nested initAuthorised(), NOT init(), so module wiring happens once.
 */
export function init() {
    /** Where an `admin.html#…` arrival scrolls to, and the one-shot state behind its second scroll.
     *  Inside init() deliberately: at module scope it would be a bare `window` reference in the one
     *  coordinator whose stated property is that importing it runs nothing. */
    const _landing = createDeepLinkLanding(window);
    // Allow ?logout in the URL to force-clear session (useful when the sign-out
    // button is unreachable due to a broken or skipped login state).
    if (new URLSearchParams(location.search).has('logout')) {
        clearSession();
        history.replaceState(null, '', location.pathname); // remove ?logout from URL
    }

    // Tear down a privileged Firebase identity whose LOCAL session has expired, so a deep link cannot
    // keep an old credential live on a shared device. Fire-and-forget and login-safe: a no-op on a
    // valid session, and it stands down if a sign-in supersedes it.
    reconcileExpiredIdentity().catch(() => {});

    // ---- Check session immediately ----
    // `let`: an in-place sign-in refreshes these inside initAuthorised(). The AL and Absence sections
    // read currentUser through a live getter, so a later save still stamps the right `changedBy`.
    let currentSession = getSession();
    let currentUser     = currentSession?.name ?? null;
    let currentIsAdmin   = CONFIG.ADMIN_NAMES.includes(currentUser);
    let currentIsManager = (CONFIG.MANAGER_NAMES || []).includes(currentUser);

    // ---- About lightbox (about-lightbox.js) — opened from the drawer logo; the header logo goes back ----
    /** @type {any} */
    let openAboutLightbox = null;
    (function() {
        const about = initAboutLightbox({
            appLabel: 'Marylebone Roster — Admin',
            getUserName: () => currentUser || 'Unknown',
        });
        if (about) openAboutLightbox = about.open;

        // Header logo: back to the calendar, asking the drawer's own question — it LEAVES the page, and
        // leaving is one question wherever it starts. The banner is for moves within it.
        wireHeaderLogo(() => leaveAfterAsking(hasUnsavedChanges, () => { window.location.href = './'; }));
    })();

    // ---- Per-card tips lightbox: content in admin-tips.js, lifecycle and filtering in tips-lightbox.js ----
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

    // THE MEMBER BAR STAYS WHERE THE DOCUMENT PUTS IT — straight after the header, an early Tab stop —
    // and admin.css places it. What CSS cannot know is three heights it lays out round: this bar's,
    // the fixed Unsaved bar's (0 while hidden) and the over-allowance question's.
    if (typeof ResizeObserver === 'function') {
        const root = document.documentElement, heights = new Map([[document.querySelector('.member-context-bar'), '--member-bar-h'],
            [document.getElementById('stagedBar'), '--staged-bar-h'], [document.getElementById('alConfirmBar'), '--al-confirm-h']]);
        const ro = new ResizeObserver(es => es.forEach(e => root.style.setProperty(/** @type {string} */ (heights.get(e.target)),
            `${e.borderBoxSize?.[0]?.blockSize ?? /** @type {HTMLElement} */ (e.target).offsetHeight}px`)));
        heights.forEach((_, el) => { if (el) ro.observe(el); });
    }
    watchScrollFade(document.querySelector('.col-side'));   // a short window scrolls the side column: the fade says so

    // ── POPULATE MEMBER DROPDOWNS ──
    // Optgroups in CONFIG.GRADE_ORDER (as the sign-in's), not teamMembers order; unlisted roles go last.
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

    /** Select `val` and return true — or leave the select and return false when no option carries it,
     *  where `.value` would empty it. @param {HTMLSelectElement} sel @param {string|undefined} val */
    function _setSelectValue(sel, val) {
        for (const o of sel.options) if (o.value === val) {
            o.selected = true;
            // Announce it: setting `selected` is invisible to every observer, so the enhanced trigger —
            // the only member name on screen — would keep naming the previous person (select-sheet-parity 8).
            sel.dispatchEvent(new Event('input', { bubbles: false }));
            return true;
        }
        return false;   // no matching option — caller may need to handle (e.g. a hidden/leaver member)
    }

    // Restore the last-used member from the shared cross-page key — if still SELECTABLE (not hidden),
    // or the field would be blank. With nothing to restore the first member is chosen HERE: WebKit,
    // unlike Chromium, does not skip the disabled placeholder. applyPermissions still locks staff.
    const _savedMember = lsGet(SELECTED_MEMBER);
    const lastMember = (_savedMember && teamMembers.find(m => m.name === _savedMember && !m.hidden))
        ? _savedMember : null;
    if (lastMember) {
        _setSelectValue(fieldMember, lastMember);
        // Persist the member so the reverse journey (admin → index) restores it.
        lsSet(SELECTED_MEMBER, lastMember);
    } else if (_savedMember) {
        lsDel(SELECTED_MEMBER);   // stale (hidden/left)
    }
    if (!fieldMember.value) _setSelectValue(fieldMember, Array.from(fieldMember.options).find(o => !o.disabled && o.value)?.value);

    // Default date = today, or the date passed from index.html via ?date=YYYY-MM-DD.
    // This preserves the month the staff member was viewing when they tapped Admin.
    const _urlDate = new URLSearchParams(location.search).get('date');
    fieldDate.value = linkableDate(_urlDate) ? /** @type {string} */ (_urlDate) : formatISO(new Date());
    fieldDate.min = `${CONFIG.MIN_YEAR}-01-01`; fieldDate.max = `${CONFIG.MAX_YEAR}-12-31`;   // the configured years; the date picker greys out past them
    // One writer owns the label's format (admin-week-editor.js).
    updateWeekNavLabel(fieldDate.value);

    // ── UNSAVED CHANGES GUARD ── An explicit flag, not dataset.type: renderWeekGrid() pre-fills rows
    // from existing overrides, and those are not unsaved changes.
    let userMadeChanges = false;

    /** True if the user has edited the week grid AND something is still staged — derived, never
     *  cleared by hand, since loads and deletes keep staged rows on screen. */
    function hasUnsavedChanges() { return userMadeChanges && _hasStagedEdits(); }

    /** Marks the grid as having unsaved changes. Call on any user interaction. */
    function markChanged() {
        userMadeChanges = true;
        // A new edit invalidates a showing over-limit bar: its batch predates the edit, and "Save anyway"
        // would write it and discard the newer edit. Save again recollects and re-checks.
        hideALConfirm('week');
    }

    // Warn browser/OS before closing or navigating away — and ask in the page before a drawer link
    // leaves, since a phone never shows the browser's prompt.
    warnOnUnload(hasUnsavedChanges);
    askBeforeLeavingByDrawer(hasUnsavedChanges);

    // Pending navigation callback — set by confirmNavigate() when unsaved changes
    // exist. Executed if the user taps "Discard changes" in the banner.
    /** @type {any} */
    let _pendingNavigate = null;
    // Element focus returns to when the unsaved banner is dismissed without navigating.
    /** @type {any} */
    let _bannerReturnFocus = null;

    (function initUnsavedBanner() {
        const banner      = document.getElementById('unsavedBanner');
        const discardBtn  = document.getElementById('unsavedDiscardBtn');
        const keepBtn     = document.getElementById('unsavedKeepBtn');
        if (!banner || !discardBtn || !keepBtn) return;
        // THE IN-PAGE QUESTION'S OWN WORDS. Every banner question is a move WITHIN the page — another
        // week, This week, another member, the date field, a jump to a booking — so it is
        // `DISCARD_QUESTION`, Overtime's in-page wording too; leaving the page asks `LEAVE_QUESTION`, in a dialog.
        banner.setAttribute('aria-label', DISCARD_QUESTION.title);
        const bannerMsg = document.getElementById('unsavedBannerMsg');
        if (bannerMsg) bannerMsg.textContent = `${DISCARD_QUESTION.title} ${DISCARD_QUESTION.message}`;
        discardBtn.textContent = DISCARD_QUESTION.confirmLabel;
        keepBtn.textContent = DISCARD_QUESTION.cancelLabel;

        discardBtn.addEventListener('click', () => {
            banner.style.display = 'none';
            // Focus goes back to the control that asked to leave once the discard has run, unless the new view took it.
            const asker = /** @type {HTMLElement|null} */ (_bannerReturnFocus);
            _bannerReturnFocus = null;
            // (A hidden button can still be the active element until the next style pass: inside the banner is lost too.)
            const lost = () => !document.activeElement || document.activeElement === document.body || banner.contains(document.activeElement);
            const refocus = () => { if (asker?.isConnected && lost()) asker.focus({ preventScroll: true }); };
            userMadeChanges = false;
            // …and disarm the over-limit bar, or "Save anyway" writes the batch just discarded.
            hideALConfirm('week');
            if (_pendingNavigate) { const fn = _pendingNavigate; _pendingNavigate = null; Promise.resolve(fn()).finally(refocus); }
            else refocus();
        });
        keepBtn.addEventListener('click', () => {
            banner.style.display = 'none';
            _pendingNavigate = null;
            // Restore focus to wherever the user was before the banner interrupted them.
            _bannerReturnFocus?.focus?.();
            _bannerReturnFocus = null;
        });
        // Escape is "Keep editing", as it declines every question — unless a dialog over it owns that Escape.
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && banner.style.display === 'flex' && !document.body.classList.contains('lb-open')) keepBtn.click();
        });
    })();

    /**
     * With unsaved changes, show the banner and keep `onConfirm` for a discard; otherwise proceed now.
     * @param {Function} onConfirm  Action to run after the user confirms discard
     * @returns {boolean} true = proceed now, false = wait for banner response
     */
    function confirmNavigate(onConfirm) {
        if (!hasUnsavedChanges()) return true;
        const banner = document.getElementById('unsavedBanner');
        if (banner) {
            _pendingNavigate = onConfirm || null;
            // Non-modal alertdialog: move focus into it so keyboard/AT users land on the
            // decision, and remember where they were so "Keep editing" can return them.
            _bannerReturnFocus = document.activeElement;
            banner.style.display = 'flex';
            document.getElementById('unsavedKeepBtn')?.focus();
        }
        return false;
    }

    // ── WEEK NAVIGATION ──
    /**
     * Move the selected week by `delta` weeks, asking first about unsaved changes.
     * @param {number} delta  Positive = forward, negative = back
     */
    function shiftWeek(delta) {
        if (!weekStepAllowed(fieldDate.value, delta * 7)) return;   // the configured years (the arrow is disabled too)
        const go = () => {
            const d = parseISODate(fieldDate.value);
            d.setDate(d.getDate() + delta * 7);
            fieldDate.value = formatISO(d);
            lastFieldDate = fieldDate.value;
            renderWeekGrid();
            // As the swipe and the date field: a Dec→Jan jump must not leave last year's figures showing.
            refreshLeaveViews();
        };
        if (confirmNavigate(go)) go();
    }

    // The week label IS the app's date picker's trigger (the OS draws nothing the app can). The input
    // stays the value holder: the picker writes `.value` and dispatches `change`, so the unsaved-changes
    // guard below still gets its say, and still reverts on a decline.
    /** @type {HTMLElement} */ (document.getElementById('weekNavLabel'))
        // `week: true` — this grid's week runs Sunday–Saturday, so the picker does too, and bands it.
        .addEventListener('click', () => openDatePicker(fieldDate, { title: 'Jump to a week', week: true }));

    /** A date inside the week on screen moves the date, not the week (`sameWeek`): the rows are the same, so nothing
     *  staged is asked about or redrawn away. Not while a save sends: its redraw is for the date Save was pressed on.
     *  @param {string} iso @returns {boolean} true when that was all there was to do */
    function moveWithinWeek(iso) {
        if (isSaveInFlight() || !sameWeek(iso, lastFieldDate)) return false;
        fieldDate.value = iso; lastFieldDate = iso;
        updateWeekNavLabel(iso);   // the arrows' limits follow the date (the last week of the last year)
        refreshLeaveViews();   // a week over New Year: the banner's year follows the date
        return true;
    }

    /** @type {HTMLElement} */ (document.getElementById('thisWeekBtn')).addEventListener('click', () => {
        if (moveWithinWeek(formatISO(new Date()))) return;
        const go = () => {
            fieldDate.value = formatISO(new Date()); lastFieldDate = fieldDate.value; renderWeekGrid();
            refreshLeaveViews();   // keep the banner year in sync
        };
        if (confirmNavigate(go)) go();
    });

    // WEEK GRID — SWIPE GESTURE. The gesture itself — lazy capture, the carousel, the cooldown — is
    // admin-week-swipe.js; what a week change MEANS stays here. No swipe with unsaved changes or no member/week.
    initAdminWeekSwipe({
        weekGrid: /** @type {HTMLElement} */ (weekGrid),
        fieldDate: /** @type {HTMLInputElement} */ (fieldDate),
        prevWeekBtn: /** @type {HTMLElement} */ (prevWeekBtn),
        nextWeekBtn: /** @type {HTMLElement} */ (nextWeekBtn),
        canNavigate: () => !hasUnsavedChanges() && !!fieldMember.value && !!fieldDate.value,
        // What a week change MEANS to Admin stays here; the gesture knows none of it.
        onWeekCommitted: (iso) => {
            lastFieldDate = iso;
            updateWeekNavLabel(iso);
            refreshLeaveViews();
            userMadeChanges = false;
        },
        onSettled: (redrawn) => { if (redrawn) renderWeekGrid(); resetBulkPills(); updateSaveBtn(); },
        shiftWeek,
    });

    // ── ANNUAL LEAVE BANNER ──
    /** The year the AL range picker is SHOWING, or null until it crosses a year (see admin-al-year.js). */
    let alPickerViewYear = /** @type {number|null} */ (null);

    // WHICH YEAR'S ALLOWANCE A JANUARY LEAVE DAY COMES OUT OF: admin-leave-year.js. Built
    // BEFORE `updateALBanner`, which reads it, so no first call can find it uninitialised.
    const _leaveYearPanel = initLeaveYearPanel({
        getMember: () => teamMembers.find(m => m.name === alMember?.value) ?? null,
        hasAuthority: hasOverrideAuthorityFor, getOverrides: getAllOverrides,
        save: (args) => setLeaveYear({ ...args, changedBy: currentUser ?? '' }),
        onSaved: () => refreshLeaveViews(),
        // A move into the earlier year goes on the clerks' figures, never the code's (admin-leave-year.js).
        allowance: { state: allowanceFiguresState, whenReady: () => whenAllowanceFigures() },
    });

    // THE ALLOWANCE BANNER AND ITS CHIP (admin-al-banner.js): every handle it reads is handed in here.
    const _alBanner = createAlBanner({
        doc: document,
        getMemberName: () => (alMember ? alMember.value : null),
        memberFor: (name) => teamMembers.find(m => m.name === name),
        getShiftDate: () => fieldDate.value,
        getPickerViewYear: () => alPickerViewYear,
        hasAuthority: hasOverrideAuthorityFor, getOverrides: getAllOverrides,
        leaveYearPanel: _leaveYearPanel,
        allowance: { state: allowanceFiguresState, held: allowanceFiguresHeld, sheetLine: allowanceSheetLine },
    });
    /** Redraw the banner and its chip — the name every caller already uses. */
    function updateALBanner() { _alBanner.update(); }

    // ── SAVE ── what one press does is admin-week-save-flow.js's; the page hands it its handles. The bar
    // is read when a save asks, not now: it is built further down.
    saveBtn.addEventListener('click', createWeekSave({ doc: document, weekGrid, fieldMember, showError, hideFeedback,
        askOverAllowance: (o) => _confirmBar.show(o) }));

    // ── Staged bar — duplicates Save / Discard at the bottom so users don't scroll up ──
    document.getElementById('stagedSaveBtn')?.addEventListener('click', () => saveBtn.click());
    document.getElementById('stagedDiscardBtn')?.addEventListener('click', () => {
        userMadeChanges = false;
        // "Save anyway" after a discard must not write the batch back.
        hideALConfirm('week');
        // The bar is about to go under the pressed button: the keyboard goes to the week's date button
        // first, rather than to the last receipt, which is about the work just thrown away.
        /** @type {HTMLElement|null} */ (document.getElementById('weekNavLabel'))?.focus({ preventScroll: true });
        renderWeekGrid();
    });

    // ── AL / sick — element handles and display helpers referenced by the member picker below ──
    // Declared here, ABOVE the fieldMember change handler, which can fire before initALSection() and
    // initSickSection() have run. Do not move them inside those init functions (.claude/rules/admin.md).
    const alMember   = /** @type {HTMLSelectElement} */ (document.getElementById('alMember'));
    const sickMember = /** @type {HTMLSelectElement} */ (document.getElementById('sickMember'));
    /** Fill (or hide) one card's "Recording for <name>" row — managers and admin only (admin.md says why).
     *  It reads the LIVE `currentIsAdmin`/`currentIsManager`: the in-place sign-in assigns those inside
     *  initAuthorised(), after this module loaded signed out. Empty name ⇒ hidden.
     *  @param {string} rowId  id of the .card-member-for row
     *  @param {string} nameId id of the .cmf-name span inside it
     */
    function _syncMemberFor(rowId, nameId) {
        const row  = document.getElementById(rowId);
        const name = document.getElementById(nameId);
        if (!row || !name) return;
        const who = (currentIsAdmin || currentIsManager) ? fieldMember.value : '';
        name.textContent = who;
        row.hidden = !who;
    }
    // "Recording for" is what each card says about its member.
    function syncMemberDisplay()     { _syncMemberFor('alMemberFor', 'alMemberForName'); }
    function syncSickMemberDisplay() { _syncMemberFor('sickMemberFor', 'sickMemberForName'); }

    // Preview refreshers from initALSection / initSickSection (assigned further down), called on a
    // member change so neither preview keeps naming the previous person.
    /** @type {(() => void) | null} */ let _refreshAlPreview   = null;
    /** @type {(() => void) | null} */ let _refreshSickPreview = null;

    /** EVERYTHING ON THE PAGE THAT SHOWS THIS MEMBER'S LEAVE AND ABSENCE, redrawn together: the AL
     *  banner and its chip, both Recorded-dates lists, and both range previews. Every path that changes
     *  what is on record, or which member or week is in view, calls THIS — lists typed by hand at each
     *  site drifted. A preview that is not set up yet is skipped. */
    function refreshLeaveViews() {
        updateALBanner(); updateALBookedBox(); updateSickBookedBox();
        _refreshAlPreview?.(); _refreshSickPreview?.();
    }

    let lastFieldMember = fieldMember.value;
    /** Point the AL/Absence cards, banner, booked lists and previews at `name` (fieldMember and
     *  fieldDate already set). ONE list for every path that switches member: a path with its own list
     *  lost resetPinned/hideALConfirm, and the booked box's ✕ could delete the previous member's periods.
     *  @param {string} name */
    function _followMember(name) {
        if (name !== lastFieldMember) _bookedPeriods.resetPinned();   // a year chosen for someone else
        lastFieldMember = name;
        lsSet(SELECTED_MEMBER, name);
        _setSelectValue(alMember, name);
        _setSelectValue(sickMember, name);
        syncMemberDisplay();
        syncSickMemberDisplay();
        refreshLeaveViews();   // an already-picked range must not keep naming the previous member
        // The over-limit bar was for the PREVIOUS view: "Save anyway" must not book the new member unchecked.
        hideALConfirm();
    }
    fieldMember.addEventListener('change', () => {
        const chosen   = fieldMember.value;
        const previous = lastFieldMember;
        const go = () => {
            // Re-assert: on the unsaved-changes path the select was reverted to `previous` below.
            _setSelectValue(fieldMember, chosen);
            _followMember(chosen);
            resetTableMemberFilter(); // also calls renderTable internally
            renderWeekGrid();
            // The new member's overrides may never have been read. renderWeekGrid paints a "loading"
            // week for an uncovered member rather than an empty one — an empty week is a claim, and
            // it would be a false one. ensureMemberLoaded is a no-op for anyone already covered, so
            // switching back to a member costs nothing and flashes nothing.
            ensureMemberLoaded(chosen).catch(() => { /* the load path renders its own retry */ });
        };
        if (confirmNavigate(go)) { go(); return; }
        // Revert the dropdown to the previously confirmed member while the banner waits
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
        // Revert the date picker while the banner waits for a decision
        fieldDate.value = lastFieldDate;
    });


    /**
     * A Saved Changes ✏️: point the week grid at that member and date, and scroll to it.
     * @param {MouseEvent} e
     */
    function handleEdit(e) {
        // closest() makes this work both directly and via delegation on tableBody.
        const btn        = /** @type {HTMLElement} */ (/** @type {Element} */ (e.target).closest('.btn-edit'));
        if (!btn) return;
        const memberName = btn.dataset.member || '';
        const date       = btn.dataset.date || '';
        const go = () => {
            // A hidden member is not in the dropdown, and going on would edit whoever IS selected.
            if (!_setSelectValue(fieldMember, memberName)) {
                // The admin reads this too, and is the one who puts a member back: not told to ask themselves.
                showError(`${memberName} isn't in the staff list (hidden or left) — can't edit their entry here. Delete it from Saved Changes, or ${currentIsAdmin ? 'put the member back on the staff list first' : 'ask the admin to put the member back on the staff list'}.`);
                return;
            }
            fieldDate.value   = date;
            lastFieldDate     = date;
            // _setSelectValue fires no 'change' event, so the fieldMember handler never runs here —
            // without this a booking made right after an ✏️ edit records against the previous member.
            _followMember(memberName);
            renderWeekGrid();
            // The row may come from a capped All-staff read, which covers nobody.
            ensureMemberLoaded(memberName).catch(() => { /* the load path renders its own retry */ });
            /** @type {HTMLElement} */ (document.querySelector('.card')).scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        if (confirmNavigate(go)) go();
    }

    /**
     * Point Change a Shift at a member and date after an AL or absence save, or the section stays on
     * the week it was showing and the save looks as if it failed.
     * @param {string} memberName
     * @param {string} date        YYYY-MM-DD — any date within the week to show
     */
    function showInChangeAShift(memberName, date) {
        const go = () => {
            _setSelectValue(fieldMember, memberName);
            fieldDate.value   = date;
            lastFieldDate     = date;
            _followMember(memberName);   // the banner and booked boxes too
            // Align the saved-changes month filter so the new days aren't filtered out.
            const monthFilter = /** @type {HTMLSelectElement} */ (document.getElementById('overridesMonthFilter'));
            if (monthFilter) monthFilter.value = date.substring(0, 7);
            renderTable();
            renderWeekGrid();
            ensureMemberLoaded(memberName).catch(() => { /* the load path renders its own retry */ });
            // The grid was rebuilt fresh from saved data — no pending edits remain.
            userMadeChanges = false;
        };
        // Re-pointing the grid would discard UNSAVED edits, so it asks as every navigation does. The
        // booking has already committed; this only governs whether the grid jumps to it.
        if (confirmNavigate(go)) go();
    }




    /** @type {any} */ let _toastTimer = null;
    /** @type {any} */ let _feedbackTimer = null;
    /**
     * @param {string} msg
     * @param {string[]} [lines] one per changed DAY — rendered as an expandable receipt. Built with DOM
     *   nodes rather than markup: the lines carry member-entered times and notes, and textContent
     *   cannot be made to mean anything but text.
     * @param {{ toast?: boolean }} [o] `toast: false` for STAGED days (Apply): the toast confirms a SAVE, and it covered the Unsaved bar.
     */
    function showSuccess(msg, lines, { toast = true } = {}) {
        clearTimeout(_feedbackTimer);
        formFeedback.className = 'feedback success';
        setStatus(formFeedback, '✓ ' + msg);
        if (lines?.length) {
            const details = document.createElement('details');
            details.className = 'save-receipt';
            const summary = document.createElement('summary');
            summary.textContent = `Show the ${lines.length === 1 ? 'day' : lines.length + ' days'}`;
            details.appendChild(summary);
            details.appendChild(receiptListNode(document, lines));
            formFeedback.appendChild(details);
        }
        // A RECEIPT DOES NOT TIME OUT: the fold is an interactive control, and a timer would drop focus
        // on <body> mid-check. It stays until the next save, error or member change replaces it.
        if (!lines?.length) _feedbackTimer = setTimeout(hideFeedback, 7000);

        // Also show a bottom-anchored toast so confirmation is visible regardless of scroll position
        if (toast) showToast('✓ ' + msg);
    }

    /**
     * The bottom-anchored confirmation, visible wherever the page is scrolled: the inline lines sit at
     * the TOP of their cards, a screen's height above the control used. Save and a recorded-dates delete.
     * @param {string} msg
     */
    function showToast(msg) {
        const toast = document.getElementById('saveToast');
        if (!toast) return;
        clearTimeout(_toastTimer);
        setStatus(toast, msg);
        toast.classList.add('visible');
        _toastTimer = setTimeout(() => toast.classList.remove('visible'), 4000);
    }

    /** Shows an error message in the week editor feedback area.  @param {string} msg */
    function showError(msg) {
        clearTimeout(_feedbackTimer);
        formFeedback.className = 'feedback error';
        setStatus(formFeedback, '⚠ ' + msg);
        formFeedback.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    /** Clears the week editor feedback area. */
    function hideFeedback() {
        formFeedback.className = 'feedback';
        hideALConfirm('week');
    }

    // ---- AL over-limit confirm bar (admin-confirm-bar.js) ----
    const _confirmBar = createConfirmBar({
        bar:           /** @type {HTMLElement} */ (document.getElementById('alConfirmBar')),
        msgEl:         /** @type {HTMLElement} */ (document.getElementById('alConfirmMsg')),
        subEl:         /** @type {HTMLElement} */ (document.getElementById('alConfirmSub')),
        saveAnywayBtn: /** @type {HTMLButtonElement} */ (document.getElementById('alConfirmSaveBtn')),
        cancelBtn:     /** @type {HTMLElement} */ (document.getElementById('alConfirmCancelBtn')),
        activeElement: () => document.activeElement, body: document.body,
        fallbackOpener: ({ batch, resume }) => batch ? saveBtn : document.getElementById(resume ? 'sickSaveBtn' : 'alSaveBtn'),
        beforeShow:    () => clearTimeout(_feedbackTimer),   // an earlier success line's fade must not take the question down
        isSaveInFlight, onBusy: showError,
        saveBatch:     executeSave,
        resumeDefault: triggerConfirmedALSave,
        // Staged rows govern Save: the bar is the AL card's too.
        afterCancel:   () => { saveBtn.textContent = 'Save changes'; updateSaveBtn(); },
    });

    /**
     * Ask the over-allowance question — the five-argument form the range cards are handed.
     * @param {string} msg @param {string} sub
     * @param {any[]|null} pendingSave the week grid's batch, or null for a range card
     * @param {any[]} [pendingDelete] @param {(() => void)|null} [resume] what "Save anyway" runs for a range card
     * @param {'week'|'al'|'sick'|'saved'} [owner] the card asking (admin-confirm-bar.js)
     * @param {(() => ({ headline: string, detail: string }|null))|null} [recheck] the asker's check, run again on new figures
     */
    function showALConfirm(msg, sub, pendingSave, pendingDelete = [], resume = null, owner, recheck = null) {
        _confirmBar.show({ msg, sub, batch: pendingSave ? { toSave: pendingSave, toDelete: pendingDelete } : null, resume, owner, recheck });
    }
    // The clerks' allowances landing (or failing) late: a question already up is asked again on them.
    onAllowanceFiguresSettled(() => _confirmBar.recheck());
    /** Take the question down — given a card, only that card's. @param {'week'|'al'|'sick'|'saved'} [onlyFor] */
    function hideALConfirm(onlyFor) { _confirmBar.hide(onlyFor); }

    // ── ANNUAL LEAVE BOOKING (logic in admin-al.js) ──
    // The TWO dropdowns open the app's own sheet. `alMember` and `sickMember` must never join: they are
    // `hidden` value holders (the member is chosen ONCE, in the top bar), and a second picker would move what
    // the SAVE reads under another person's name. select-sheet-parity refuses a hidden id here.
    initSelectSheets([
        { id: 'fieldMember',          title: 'Which member are you working on?', searchLabel: 'Search staff' },
        { id: 'overridesMonthFilter', title: 'Show which month?' },
    ], { createLightbox });

    _refreshAlPreview = initALSection({
        alMember,
        syncMemberDisplay,
        populateMemberDropdown, lastMember,
        updateALBanner, updateALBookedBox, refreshLeaveViews,
        // ONLY the AL picker feeds this: the Absence card has no per-year figure (admin-sick.js).
        setALPickerYear: (/** @type {number} */ y) => { alPickerViewYear = y; },
        getCurrentUser: () => currentUser, showALConfirm, hideALConfirm: () => hideALConfirm('al'), showInChangeAShift,
        showSuccess, allowance: { state: allowanceFiguresState, whenReady: () => whenAllowanceFigures(), held: allowanceFiguresHeld },
    })?.updateAlPreview ?? null;

    // ── SICK DAYS RECORDING  (logic in admin-sick.js) ──
    _refreshSickPreview = initSickSection({
        sickMember,
        syncSickMemberDisplay, populateMemberDropdown, lastMember,
        updateSickBookedBox, refreshLeaveViews, getCurrentUser: () => currentUser, showInChangeAShift,
        showSuccess,   // an absence can take back a day in lieu (admin-sick.js): the bar, as the Absence card's
        // …and its sixth, the re-check on the clerks' figures arriving, is passed on (admin-confirm-bar.js).
        showALConfirm: (/** @type {string} */ m, /** @type {string} */ sub, /** @type {any} */ p, /** @type {any[]} */ d, /** @type {any} */ r, /** @type {(() => ({ headline: string, detail: string }|null))|null} */ rc) => showALConfirm(m, sub, p, d, r, 'sick', rc),
        hideALConfirm: () => hideALConfirm('sick'),
        allowance: { state: allowanceFiguresState, whenReady: () => whenAllowanceFigures(), held: allowanceFiguresHeld },
    })?.updateSickPreview ?? null;


    // A RECORDED-DATES ROW'S ✕ (admin-period-delete.js): every page handle and Firebase call is handed in here.
    const deletePeriodOverrides = createPeriodDelete({
        getOverrides: getAllOverrides, members: teamMembers, isRestGap, isRead: hasOverrideAuthorityFor,
        showConfirm: showALConfirm,
        sessionReady, signedIn: () => !!auth.currentUser,
        commit: (shown) => withSlowSaveNotice(writeWithClaimRetry(() => deleteIfUnchanged(shown)), { held: false }),
        removeFromCache,
        afterDelete: () => { renderTable(); refreshLeaveViews(); },
        syncWeek: syncWeekAfterOwnWrite,
        showToast,
    });

    // THE RECORDED-DATES LIST is admin-booked-periods.js (its date helpers admin-period-dates.js);
    // every handle it needs is passed in here, and nothing about the list is decided in this file.
    const _bookedPeriods = createBookedPeriods({
        doc: document,
        // THE WINNER MAP, not a filter over every historical document — resolve which doc
        // owns the date first, then ask what it is. Why it matters: al-entitlement.js.
        getEntries: (memberName, type) => winningEntriesOfType(getAllOverrides(), memberName, type),
        hasAuthority: hasOverrideAuthorityFor,
        memberFor:    name => teamMembers.find(m => m.name === name),
        isSunday,
        mergePeriods: mergeBookedPeriods,
        isRestGap,
        addDays,
        monthAbb:     MONTH_ABB,
        // Built once per render and handed to `cfg.consumes`. `consumesEntitlement` reads
        // `replacedType` off it, which is the only surviving record of what an AL doc replaced —
        // without it a swapped-in working day reads as a rest day and drops out of the list.
        memberDateMap: buildMemberDateMap,
        fmtDate:      fmtPeriodDate,
        fmtRange:     fmtPeriodRange,
        onDelete:     deletePeriodOverrides,
        onRendered:   boxId => _landing.settle(boxId),
    });

    // The Calendar's leave panel links here for one year (`?alYear=2027#alBookedBox`).
    const _linkedAlYear = new URLSearchParams(location.search).get('alYear');
    if (_linkedAlYear && /^\d{4}$/.test(_linkedAlYear)) _bookedPeriods.pin('alBookedBox', _linkedAlYear);

    /** @param {Parameters<ReturnType<typeof createBookedPeriods>['render']>[0]} cfg */
    function _renderBookedPeriods(cfg) { _bookedPeriods.render(cfg); }

    /** The Absence card's Recorded dates, merged across base-roster rest days as the AL list is. */
    function updateSickBookedBox() {
        _renderBookedPeriods({
            type:       'sick',
            memberName: sickMember.value,
            boxId:      'sickBookedBox',
            bodyId:     'sickBookedBody',
            countFn:    n => `${n} day${n !== 1 ? 's' : ''}`,
            countClass: 'sick-period-count',
            feedbackId: 'sickFeedback',
        });
    }

    initCardCollapse('sickBookedToggle', 'sickBookedBody', 'sickBookedChevron');

    // ── INIT — runs last so all dropdowns are populated ──

    function applyPermissions() {
        if (currentIsAdmin || currentIsManager) return; // full access — nothing to restrict

        // Non-admin: lock every member selector to their own name, and flag <body> so the sticky
        // member bar (admin.css) stands down for a name that cannot change.
        document.body.classList.add('member-locked');
        const _memberSelectable = _setSelectValue(fieldMember, currentUser);
        if (!_memberSelectable) {
            // Not selectable — a leaver whose session is still valid. The disabled selects would stay on
            // the FIRST member, so every booking would target the WRONG person: clear them, so every
            // write path's `if (!member) return` blocks, and say why.
            fieldMember.selectedIndex = -1;
            alMember.selectedIndex = -1;
            sickMember.selectedIndex = -1;
            fieldMember.disabled = alMember.disabled = sickMember.disabled = true;
            // The week grid says it too, in the same words (`renderWeekGrid`), where it said "Select a date above".
            document.querySelectorAll('#alToggleHeader .hint, #sickToggleHeader .hint, #overridesToggleHeader .hint')
                .forEach(el => { el.textContent = NOT_ON_ROSTER_LINE; });
            console.warn(`[Admin] Signed-in member "${currentUser}" is not a selectable roster member (hidden/leaver) — booking selectors blocked.`);
            return;
        }
        fieldMember.disabled  = true;
        syncMemberDisplay();
        _setSelectValue(alMember, currentUser);
        alMember.disabled     = true;
        _setSelectValue(sickMember, currentUser);
        sickMember.disabled   = true;
        // And the absence card's member row: with the select disabled no change event re-syncs it.
        syncSickMemberDisplay();
        lsSet(SELECTED_MEMBER, currentUser);

        // Reword card hints to use first-person language for self-service users
        const sickHint = document.querySelector('#sickToggleHeader .hint');
        const savedHint = document.querySelector('#overridesToggleHeader .hint');
        // NO AL hint here: admin.html's own is audience-neutral. One sentence, one home (al-copy-parity).
        if (sickHint)  sickHint.textContent = 'Record your own absence days — for any reason';
        if (savedHint) savedHint.textContent = 'Your saved changes — ✎ to edit, ✕ to delete';

        // Nothing auto-opens: every card ships collapsed for everyone. An auto-open must never be a
        // SECOND writer of a collapse state. DECISIONS.md → "Admin task navigator".
    }

    // ── ANNUAL LEAVE — booked dates collapsible box ──
    function updateALBookedBox() {
        const alFrom = /** @type {HTMLInputElement|null} */ (document.getElementById('alFrom'));
        _renderBookedPeriods({
            type:       'annual_leave',
            memberName: alMember.value,
            boxId:      'alBookedBox',
            bodyId:     'alBookedBody',
            // THE SAME RULE THE BANNER USES — the function itself, so the two cannot disagree about a day.
            consumes:   consumesEntitlement,
            // …but a Spare day past its week's four is LISTED, since the member is off.
            listed:     costsWithoutSpareCap,
            // CHRISTMAS LEAVE — on record here, never counted (christmas-leave.js); and for any later year shown.
            christmas:  christmasLeaveByYear({ member: teamMembers.find(m => m.name === alMember.value),
                                               overrides: getAllOverrides(), thisYear: new Date().getFullYear() }),
            christmasFor: year => christmasLeaveDates({ member: teamMembers.find(m => m.name === alMember.value), year, overrides: getAllOverrides() }),
            // "3 days", not "3 days AL": the title says so, and it keeps the row on ONE line at 375px.
            countFn:    n => `${n} day${n !== 1 ? 's' : ''}`,
            countClass: 'al-period-count',
            feedbackId: 'alFeedback',
            // THE SAME YEAR THE BANNER IS TALKING ABOUT (admin-al-year.js); a tapped chip outranks it.
            preferredYear: alFigureYear({ pickedFrom: alFrom?.value, pickerViewYear: alPickerViewYear,
                                          shiftDate: fieldDate.value, today: new Date() }),
        });
    }

    initCardCollapse('alBookedToggle',      'alBookedBody',   'alBookedChevron');

    // ── CARD COLLAPSE — AL, Sick, Overrides ──
    initCardCollapse('alToggleHeader',          'alBody',            'alChevron');
    initCardCollapse('sickToggleHeader',        'sickBody',          'sickChevron');
    initCardCollapse('overridesToggleHeader',   'overridesBody',     'overridesChevron');


    // Admin does not print: printing shows a "use the Calendar" notice (admin.css @media print).

    /** The page for a login it is not for: the role card, on both routes here — the page loaded for that login,
     *  or that login made on this page's own sign-in card (the start-up decides again after it, page-start.js).
     *  @param {string|null} member */
    function refuseThisLogin(member) {
        currentUser = member;   // the drawer and About name whoever this page refused, not the nobody it loaded for
        // NOT FOR THIS LOGIN (owner, 24 Nov 2026): the page says why, as Pay's role card does. The card
        // replaces the page (admin.css → `body.role-unsupported`), with the drawer and About as a way out. Its
        // session is the start-up's (`refusalKeepsSession`) — `sessionReady` must not go unfulfilled here.
        document.body.classList.add('auth-ready', 'role-unsupported');
        document.getElementById('adminRoleCard')?.classList.remove('hidden');
        wireNavPanel();
        markPageReady();
    }

    /**
     * Authorised (signed-in) init body — AUTH_AND_SESSIONS.md → "In-place sign-in". Runs exactly once per page
     * life: on a signed-in load, or from the start-up's continuation (page-start.js), which has already
     * re-established and guarded the member's own Firebase session and run the forced set-password step.
     */
    function initAuthorised() {
        // Refresh identity — on the in-place path the module loaded signed-out, so re-read the just-saved
        // session (saveSession ran before onSuccess). No-op re-read on a normal signed-in load.
        currentSession = getSession();
        currentUser     = currentSession?.name ?? null;
        currentIsAdmin   = CONFIG.ADMIN_NAMES.includes(currentUser);
        currentIsManager = (CONFIG.MANAGER_NAMES || []).includes(currentUser);
        // All dropdowns are now populated — apply permissions then load data
        document.body.classList.add('auth-ready');
        // The page's content is on screen from this line (`.container` is hidden until `auth-ready`).
        markPageReady();
        applyPermissions();
        // SYNC THE BOOKING SELECTS FROM THE MEMBER FIELD: a RESTORED member never fires the change handler.
        // AFTER applyPermissions, which sets `alMember.disabled` — or the LEAVER branch, which clears the
        // selects, would show a colleague's name under "no longer on the roster".
        if (fieldMember.value && !alMember.disabled) {
            _setSelectValue(alMember, fieldMember.value);
            _setSelectValue(sickMember, fieldMember.value);
            syncMemberDisplay();
            syncSickMemberDisplay();
            // AND REPAINT THE PREVIEWS, which rendered once at init, before this.
            _refreshAlPreview?.();
            _refreshSickPreview?.();
        }
        // Bulk-bar pills from PILL_TYPES, minus 'other' — deliberately: its flavour is per-row, and a
        // bulk Other ALWAYS failed at save. A bulk flavour sub-selector, never the bare pill, if needed.
        const _bulkPillsContainer = document.getElementById('bulkTypePills');
        if (_bulkPillsContainer) {
            _bulkPillsContainer.innerHTML = PILL_TYPES.filter(t => t !== 'other').map(t => typePillHtml(t)).join('');
        }
        // UNSAVED WEEK EDITS OUTLIVE THE PAGE: iOS discards a hidden page and a swipe back asks nothing,
        // so the staged rows are kept whenever the page is hidden and offered on the next load (unsaved-draft.js).
        const _draft = createDraftSlot({ page: 'admin', by: currentUser ?? '', usable: (d) => Array.isArray(d.rows) && d.rows.length > 0 });
        initOverrides({
            currentUser,
            currentIsAdmin,
            currentIsManager,
            showSuccess,
            showError,
            onAfterSave: () => {   // does NOT touch userMadeChanges: loads call this too (review A4)
                // …the previews too: a range already picked, drawn while this member's records were
                // still loading, asked about rest days its records answer.
                refreshLeaveViews();
                if (!hasUnsavedChanges()) _draft.forget();   // saved: the kept copy is not work any more
            },
            markChanged,
            onEditRow: handleEdit,
            // a Saved Changes delete that lowers an allowance asks first (admin-saved-changes.js)
            showALConfirm: (/** @type {string} */ m, /** @type {string} */ sub, /** @type {any} */ p, /** @type {any[]} */ d, /** @type {any} */ r, /** @type {(() => ({ headline: string, detail: string }|null))|null} */ rc) => showALConfirm(m, sub, p, d, r, 'saved', rc),
        });
        // Each kept row carries the whole record its row was DRAWN from (readWeekDraft), checked on Restore.
        keepDraftWhenHidden(hasUnsavedChanges, {
            keep: () => _draft.keep({ member: fieldMember.value, date: fieldDate.value }, keptWeekDraft(readWeekDraft(weekGrid), sendingDays(), fieldMember.value)),
            forget: () => _draft.forget(),
        });
        /** Offered once the member it is for has loaded, to somebody who may still edit them; Restore shows that member
         *  and week and puts back each row whose saved record has not changed since. */
        const _offerDraft = async () => {
            const d = _draft.peek(), member = String(d?.scope.member ?? ''), date = String(d?.scope.date ?? '');
            if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(date) || ![...fieldMember.options].some(o => o.value === member)
                || !(currentIsAdmin || currentIsManager || member === currentUser)) return;
            await ensureMemberLoaded(member).catch((e) => console.warn('[Admin] Draft offer: the member did not load:', e));
            if (!hasOverrideAuthorityFor(member)) return;   // kept, for a load that can read what it was edited over
            const onDay = buildMemberDateMap(member);   // a row whose save has since LANDED is not offered back (rule 6)
            await _draft.offer({ ask: confirmDialog, unsaved: (kept) => unsavedWeekDraft(kept.data, (d) => onDay.get(d), (id) => getAllOverrides().some(o => o.id === id)), apply: async (kept) => {
                showInChangeAShift(member, date);
                await ensureMemberLoaded(member).catch((e) => console.warn('[Admin] Draft restore: the member did not load:', e));
                // ONLY ON ITS OWN MEMBER AND WEEK. With changes staged here the jump stops at "Discard or
                // keep editing?", and the rows would go onto the member on screen. Not put back: the slot keeps it.
                if (fieldMember.value !== member || fieldDate.value !== date) {
                    showError(hasUnsavedChanges()
                        ? 'Your unsaved changes weren’t put back, because this week has changes of its own. Save or discard them, and yours will be offered again the next time you open Admin.'
                        : 'Your unsaved changes weren’t put back, because a different member or week is on screen. They’ll be offered again the next time you open Admin.');
                    return false;
                }
                const heldNow = buildMemberDateMap(member);   // read after the load above: what each day holds NOW
                const { put, left } = applyWeekDraft(weekGrid, kept.data.rows, (d) => heldNow.get(d));
                if (put) markChanged();
                updateSaveBtn();
                (put ? showSuccess : showError)(weekRestoredLine(put, left.map(formatDisplay)));
            } });
        };
        // Loads the SELECTED MEMBER only (admin-override-coverage.js). Drawn FIRST, so the week says
        // "Loading…" while it reads.
        renderWeekGrid();
        loadOverrides().then(_offerDraft).catch((err) => console.error('[Admin] The unsaved-changes offer failed:', err));
        // AN INSTALLED APP STAYS OPEN FOR DAYS, and this week was read once, its "Today" stamped as it
        // drew. Back after five minutes away, with nothing staged and nothing sending, it is read again.
        onReturnToPage(5 * 60_000, () => { if (!hasUnsavedChanges() && writesInFlight() === 0 && !isSaveInFlight()) loadOverrides(); });

        // WHERE A HASH LANDS is `admin-deep-link.js`'s decision — which folds to open (a nested
        // target needs its card AND its own), and what to scroll to. This opens and scrolls, and
        // owns neither rule; `openCollapsibleCard` stays here because it is what keeps
        // `aria-expanded` in step, and a second opener would be a second place to forget that.
        const _deepLink = resolveDeepLink(location.hash, document);
        if (_deepLink) {
            for (const f of _deepLink.folds) openCollapsibleCard(f.body, f.chevron);
            _landing.arrive(_deepLink);
        }
        // Nav panel — here, on both paths, so it renders once with the signed-in identity (the full-screen
        // card covers the burger while a sign-in is up).
        wireNavPanel();
    }

    // An update reload waits for unsaved changes, and a write still on its way (a range commits in chunks);
    // both are re-asked at the moment of reloading.
    registerServiceWorker({
        beforeReload: () => reloadWhenNotBusy(() => hasUnsavedChanges() || writesInFlight() > 0),
        isBusy: () => hasUnsavedChanges() || writesInFlight() > 0,   // a notification tap asks too
    });

    // ── Navigation panel ─────────────────────────────────────────────────────────
    function wireNavPanel() {
        initNavPanel({
        // Drawer Circular/Newsletter read waits for the session (AUTH_AND_SESSIONS.md → "The two-phase load (E1)").
        authReady: sessionReady,
            currentPage: 'admin',
            memberName:  currentUser,
            ...navGatesFor(currentUser),   // the pill gates (auth-policy.js), as on every page
            onLogoClick: () => openAboutLightbox?.(),
            // Unsaved week-grid edits are asked about BEFORE anything is released (page-session.js).
            beforeSignOut: askBeforeSignOut(hasUnsavedChanges),
            onSignOut:   () => signOutAndLeave(),
        });
        // Calendar pill: the week's date in the link, so the Calendar opens on the month being edited. Wired
        // HERE, guarded per element: a teardown re-injects a FRESH pill, and the guard stops a double attach.
        const calPill = /** @type {HTMLElement|null} */ (document.querySelector('.nav-panel-pill--calendar'));
        if (calPill && !calPill.dataset.monthPersistWired) {
            calPill.dataset.monthPersistWired = '1';
            calPill.addEventListener('click', () => {
                if (fieldDate.value) calPill.setAttribute('href', `./?date=${fieldDate.value}`);
                // Let the <a> navigate normally
            });
        }
    }

    // The shared start-up (page-start.js), LAST, once everything above is wired. The policy is "any named
    // user" (the admin/manager split gates ACTIONS, in applyPermissions). 'login' iff no local session:
    // nothing loads until a confirmed sign-in runs initAuthorised() in place, and NOTHING may be awaited on
    // that path (AUTH_AND_SESSIONS.md → "The login freeze"). 'forbidden' only for an "Other Staff" login
    // (owner, 23 Nov 2026), who has no roster to record leave against. The drawer is wired by
    // initAuthorised() and by the refusal, so it renders once, with the signed-in identity.
    startPage({ page: 'admin', label: 'Admin', about: ADMIN_SIGN_IN_ABOUT, refusalKeepsSession: true,
        run: initAuthorised,
        refuse: (_decision, { member }) => refuseThisLogin(member) });
}

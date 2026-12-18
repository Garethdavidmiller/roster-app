// @ts-check
/**
 * link-designer-app.js — Coordinator for link-designer.html.
 *
 * Owns: the page gate, every path that can replace or discard the working copy and the question each asks, the save
 * conversation, and the wiring of the modules below. No Firestore read or write of its own: designs go through
 * link-designer-design-store.js.
 * Does NOT own: the working copy's STATE or any transition of it (link-designer-working-state.js — the paths here call
 * its operations, never assign, and its header holds the orderings they depend on), nor what the other
 * `link-designer-*.js` modules own (masthead, compare, analysis, grid, paint bar, window editor, Build press, generator
 * targets, bin/import/shortlist, paused page, orientation, action words, print masthead, save row, and the maths — no
 * DOM, no Firebase there). The module list is FILE_INDEX.md's `link-designer-*.js` rows.
 */

import { db, doc, getDoc, getDocFromCache, setDoc, deleteField, collection, getDocs, serverTimestamp, runTransaction, COLLECTIONS, writeWithClaimRetry, whenOwnWritesSentFor } from './firebase-client.js';
import { initNavPanel } from './nav-panel.js';
import { getSession, sessionReady, reconcileExpiredIdentity } from './session.js';
import { navGatesFor, linkDesignerEnabled } from './auth-policy.js';
import { startPage } from './page-start.js';
import { initCardCollapse, createLightbox, confirmDialog, promptDialog } from './overlay.js';
import { MAX_DESIGN_NAME, checkDesignName, proposeCopyName } from './link-designer-design-naming.js';
import { createDesignHeader, proposeNewDesignName, lastSaveTime } from './link-designer-design-header.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { CARD_TIPS } from './link-designer-tips.js';
import { registerServiceWorker, reloadForUpdate } from './sw-register.js';
import { markPageReady } from './perf-reporter.js';
import { lsGet, lsSet } from './ls.js';
import {
    ROTATING_LINES,
    normaliseCustomShift, normalisePatterns,
    MIN_REST_MINUTES,
    SPARE_WORKED_DAYS,
} from './link-designer-design.js';
import { createWindowEditor } from './link-designer-window-editor.js';
import { createBrushBar } from './link-designer-brush-bar.js';
import { createDesignGrid, shiftOptionsHtml } from './link-designer-grid.js';
import { initBuildButton, STILL_LOADING } from './link-designer-build-button.js';
import { initLinksAnalysis } from './link-designer-analysis.js';
import { deepCopyPatterns, binEntryFromDoc, docPayload, binEntryFrom, liveEntryFrom, recordSave, isPre26Design } from './link-designer-design-doc.js';
import { splitDesignDocs, binOldOnLoad, binOldOnRefresh, readCannotAnswer, byDesignName, designToOpen, emptyStateFor } from './link-designer-design-load.js';
import { createDesignLibrary } from './link-designer-design-library.js';
import { PROPOSALS, PROPOSAL_NAMES, isProposalId, proposalById, proposalCopyName, proposalDisplayName } from './link-designer-proposals.js';
import { createTargetPanel, customShiftRefusal, CUSTOM_SHIFT_PROMPT } from './link-designer-generator-targets.js';
import { withSurplusLines } from './link-designer-build-press.js';
import { normaliseWindow } from './link-designer-window.js';
import { printOrExplain, explainNoPrint } from './print-guard.js';
import { createPrintPrep } from './link-designer-print.js';
import { shiftOptionLists, currentLinkBaseline } from './link-designer-today.js';
import { initLinksCompare, compareChipsHtml } from './link-designer-compare.js';
import { listRowSig, mergeListAnswer, baselineFromEntry } from './link-designer-concurrency.js';
import { createWorkingState } from './link-designer-working-state.js';
import { createDesignStore } from './link-designer-design-store.js';
import { createQueuedSaves, stillUnsaved, refusedMakeLine } from './link-designer-queued-saves.js';
import { hasUnconfirmedWrite, writeFailureLine } from './claim-retry.js';
import { askBeforeSignOut, askBeforeLeavingByDrawer, signOutAndLeave, warnOnUnload, keepDraftWhenHidden, reloadKeepingDraft, DISCARD_QUESTION } from './page-session.js';
import { createDraftSlot, draftBaseline } from './unsaved-draft.js';
import {
    sortByDeleted, deleteOutcomeLine, renameRefusedLine,
} from './link-designer-deletion.js';
import { PAUSED, renderPaused } from './link-designer-paused.js';
import { initLinksAbout, initLinksWelcome } from './link-designer-orientation.js';
import { printMastheadHtml } from './link-designer-print-masthead.js';
import { saveRowStatus as _saveRowStatus, saveRowSays, emptyStateStatus, paintLastSaved as updateLastSaved } from './link-designer-save-row.js';
import {
    QUEUED_SAVE, REFUSED_SAVE, LOAD_FAILED_NO_MAKE, stillMakingLine, madeNotOpenedLine, proposalInPlaceLine, oldLengthBinLine,
    overwriteQuestion, deletedElsewhereQuestion, keepBothQuestion,
    UPDATE_RELOAD_QUESTION, saveCopyQuestion, deleteQuestion, underWayLine, stillSavingLine, notDeletedLine, editedWhileDeletedLine,
    stillOnScreenLine, NOT_SAVED_STILL_HERE, savedButLaterLine, notSavedMovedOnLine, queuedRefusedNotOpenLine, nameFirstSavePrompt,
} from './link-designer-action-words.js';


// The body is an exported init(), called by link-designer-boot.js (CSP blocks an inline module script), so the
// access gate can RETURN early instead of throwing, and an in-place sign-in can run it again.

// The CURRENT init pass's `dirty`: with an in-place sign-in init() runs twice and the service worker is registered on
// the first, whose own `dirty` stays false — a direct closure would reload without the unsaved-changes question.
let _isDirty = () => false;

export function init() {
    // SATIN ONLY since 2.6 (docs/SATIN_ONLY_PLAN.md): the page's markup carries its head and classes, and its stylesheet the
    // rules. What every card page shares is still started by satin-dress-cards.js until the shared layer moves (step 10);
    // before the access gate, so the sign-in and paused screens wear it too, and once however often init() runs
    // (startSatinPage's own guard).
    import('./satin-dress-cards.js').then(m => m.startSatinPage('links')).catch(err => console.error('[satin] could not start:', err));
    // Before the access gate: a signed-out visit returns below and would otherwise never update the SW.
    registerServiceWorker({
        isBusy: () => _isDirty() || hasUnconfirmedWrite(),   // a notification tap asks first
        async beforeReload() {   // sw-register ignores the return, so the async dialog below is safe
            // A write of UNKNOWN outcome holds the update outright (AUTH_AND_SESSIONS 22).
            if (hasUnconfirmedWrite()) return;
            // Answered, the browser's "Leave site?" must not ask again in words that contradict "kept"; the draft is
            // still kept (`reloadKeepingDraft`). Not a bare reload: `reloadForUpdate` notes a release caused the next load.
            if (!_isDirty() || await confirmDialog(UPDATE_RELOAD_QUESTION)) reloadForUpdate(() => reloadKeepingDraft());
        },
    });
    // An expired session's lingering identity is torn down, so a deep link cannot keep an old credential live.
    reconcileExpiredIdentity().catch(() => {});   // it logs its own failures

    // ── SESSION: link designers only ──
    // The shared start-up (page-start.js): the Back guard, the policy from the LOCAL session, the in-place sign-in
    // (after which init() runs again, once, decided afresh) and, for a designer, their OWN named session re-established
    // (or every write fails), the set-password step and the error reporter. A signed-in non-designer goes to Admin.
    // PAUSED (owner, 27 Nov 2026; CONFIG.LINK_DESIGNER_ENABLED) is decided FIRST, so everyone — signed
    // in or not, the admin included — gets a "paused" note and the drawer, no sign-in and nothing read.
    if (!startPage({ page: 'links', label: 'Link Designer', again: init,
        decide: (_session, byPolicy) => (linkDesignerEnabled() ? byPolicy() : PAUSED),
        refuse: (decision) => (decision === PAUSED ? renderPaused() : window.location.replace('./admin.html')) })) return;
    const currentSession  = getSession();
    const currentUser     = currentSession?.name ?? null;
    const isAdmin         = navGatesFor(currentUser).isAdmin;   // auth-policy.js's one reading of the role

    document.body.classList.add('auth-ready');   // the page is on screen from here
    markPageReady();

    /** @type {any} */ let openAboutLightbox = null;   // set below, by link-designer-orientation.js's About

    initNavPanel({
        authReady: sessionReady,   // the drawer's documents read once the session is in (AUTH_AND_SESSIONS.md → "The two-phase load (E1)")
        currentPage:     'links',
        memberName:      currentUser,
        ...navGatesFor(currentUser),   // the pill gates (auth-policy.js); the page gate above already required the designer role
        onLogoClick:     () => openAboutLightbox?.(),
        // Asked BEFORE the drawer releases this device's push record, so a cancel leaves it intact.
        beforeSignOut: askBeforeSignOut(() => ws.dirty),
        onSignOut:     () => signOutAndLeave({ to: './' }),
    });

    const DESIGNS_COL = collection(db, COLLECTIONS.linkDesigns);
    const ACTIVE_KEY = 'myb_links_active_design';   // the design open last visit

    // The shift times offered — the MAIN roster's, and for the cell sheet the default table's too (link-designer-today.js).
    const { early: EARLY_SHIFTS, earlyOptions: EARLY_OPTIONS, lateOptions: LATE_OPTIONS } = shiftOptionLists();

    // ── STATE ──
    // The working copy, `dirty`, the ids, the baseline and `activation` have ONE owner (link-designer-working-state.js):
    // read through its getters, changed only through its named transitions.
    const ws = createWorkingState({ remember: (id) => lsSet(ACTIVE_KEY, id) });
    _isDirty = () => ws.dirty;   // this pass's flag, for the service worker's reload
    // Unsaved work kept for a page that goes without asking — offered only with a grid it can restore WHOLE.
    const draftSlot = createDraftSlot({ page: 'links', by: currentUser ?? '', usable: (d) => !!d.patterns && typeof d.patterns === 'object' && Object.keys(d.patterns).length > 0 });
    /** Designs with a save in flight — by id, or 'unsaved' for ANY first save. Never the design object: a window
     *  edit or a build replaces it mid-save, re-enabling Save for a second create. PER DESIGN, so a write that
     *  cannot finish never locks the others. */
    const savingKeys = new Set();
    const savingHere = () => savingKeys.has(ws.designId ?? 'unsaved');
    /**
     * The saved design to open when the open one goes (deleted, shortlisted away, an empty page filled): the first with
     * no save in flight. One still saving would open from its pre-save entry, and its next save met the in-flight one
     * as somebody else's, in the designer's own name (`selectDesign` refuses it too).
     */
    const firstNotSaving = () => designs.find(x => !savingKeys.has(x.id));
    /** True until the designs' read has answered (links-app-1): it REPLACES the working copy when it lands, so
     *  until then nothing that would make or open a design is offered. */
    let listLoading = true;
    /** The loading state's words, read from the markup (written as the loading state), so a retry says the same. */
    const LOADING_COPY = {
        title: document.querySelector('#linksEmptyState .link-designer-empty-title')?.textContent ?? '',
        msg:   document.getElementById('linksEmptyMsg')?.innerHTML ?? '',
    };
    let loadFailed      = false;

    // The paint bar OWNS the armed brush (link-designer-brush-bar.js); the grid and the Escape key only ask for it.
    const brushBar = createBrushBar({ getDesign: () => ws.design, isComparing: () => compare.isCompareMode(), askCustomShift, customPrompt: CUSTOM_SHIFT_PROMPT });
    const { render: renderBrushBar, dearm: dearmBrush } = brushBar;
    /** @type {Array<{id:string, name:string, patterns:Object, window?:*, updatedAt:*, savedAt?:Date, updatedBy:string, revision?:number|null}>} */
    let designs         = [];
    let binnedOnLoad = 0;
    const PROPOSAL_ENTRIES = PROPOSALS.map(p => ({ id: p.id, name: proposalDisplayName(p), ref: p.ref, patterns: p.patterns, window: null, updatedAt: null, updatedBy: '' }));
    /** The import panel, the bin and Keep only the shortlist (link-designer-design-library.js), once the store exists. @type {any} */
    let library = null;
    const _bin = () => library ? library.binList() : [];   // newest first, the library's

    /**
     * An accepted edit of the staffed window (link-designer-window-editor.js). It marks the design DIRTY — the window
     * is part of the proposal. @param {any} next
     */
    function setWindow(next) {
        if (!ws.edit(d => ({ ...d, window: next }))) return;
        updateSaveBtn();
        renderCoverageCard();   // repaints the editor, so the moved flag follows the change
        compare.renderCompare();   // the column heads and the analysis read the window too
    }

    /** @type {() => void} */ let paintWindowEditor = () => {};
    // The Coverage CARD — heat map, window editor and the summary strip — is ONE call: as three, the first build
    // painted the chart and not the editor.
    function renderCoverageCard() { renderCoverageChart(); paintWindowEditor(); renderSummary(); }
    const { renderCoverageChart, renderDesignChecks, renderSummary } = initLinksAnalysis({
        getDesign: () => ws.design,
        getBaseline: () => currentLinkBaseline(),   // today's link, measured once (link-designer-today.js)
        // A thunk: `compare` owns compare mode and is declared below.
        isComparing: () => compare.isCompareMode(),
    });
    paintWindowEditor = createWindowEditor({ getDesign: () => ws.design, setWindow });

    /** The options of any shift list — the cell sheet's (`includeRdSpare`) or the generator's time selects — on the
     *  times this page offers (link-designer-grid.js). @param {string|null} currentVal @param {boolean} includeRdSpare */
    function buildShiftOptions(currentVal, includeRdSpare = false) {
        return shiftOptionsHtml(currentVal, includeRdSpare, { early: EARLY_OPTIONS, late: LATE_OPTIONS });
    }

    // Compare mode OWNS its state (link-designer-compare.js); the coordinator only asks for it or resets it.
    const compare = initLinksCompare({
        getDesigns: () => [...designs, ...PROPOSAL_ENTRIES], getActiveDesignId: () => ws.openId, getDesign: () => ws.design,
        renderDesignPicker, renderGrid, renderBrushBar, dearmBrush,
    });

    // ── DESIGN MANAGEMENT ──
    /** @type {ReturnType<typeof createDesignHeader>|null} the masthead (link-designer-design-header.js) */
    let header = null;
    /** Both Save buttons — the masthead's and the sticky row's. One label, one state. */
    const _saveBtns = () => /** @type {HTMLButtonElement[]} */ (['linksSaveBtnTop', 'linksSaveBtn'].map(id => document.getElementById(id)).filter(Boolean));
    /** The designs whose last write is only in THIS BROWSER's queue (links-app-4): the masthead's pill says "Saved in
     *  this browser" for the open one, where "Saved" read as everybody having it. @type {Set<string>} */
    const queuedIds = new Set();
    /** The SAVES only this browser holds, whose copies are kept until the server answers (link-designer-queued-saves.js). */
    const queuedSaves = createQueuedSaves();
    const _headerState = () => ({
        designs, activeId: ws.designId, design: ws.design, dirty: ws.dirty, currentUser, saving: savingHere(),
        proposals: PROPOSAL_ENTRIES, proposalId: ws.proposalId,
        queued: !!ws.designId && queuedIds.has(ws.designId),
        // Nothing opens a design until the read has answered, and not at all once it has failed (LOAD_FAILED_NO_MAKE).
        pickerLocked: listLoading || loadFailed,
    });

    /** Wire the masthead + its two sheets (picker, ··· More), once. The More rows keep their ids. */
    function initDesignPicker() {
        const $ = (/** @type {string} */ id) => document.getElementById(id);
        const onRename = () => { if (ws.designId) renameDesign(ws.designId); };
        header = createDesignHeader({
            pickList: $('designPickList'), pickerSub: $('designPickerSub'), pickerButton: /** @type {HTMLButtonElement|null} */ ($('designPickerBtn')),
            faceName: $('designFaceName'), eyebrow: $('designEyebrow'), count: $('designCount'),
            masthead: $('designMasthead'), avatar: $('designAvatar'),
            whoName: $('designWhoName'), whoRole: $('designWhoRole'),
            status: $('designStatus'), statusLong: $('designStatusLong'), statusShort: $('designStatusShort'),
            saveButtons: _saveBtns(),
            renameButtons: /** @type {HTMLButtonElement[]} */ ([$('designRenameBtn')].filter(Boolean)),
            // Disabled state only: its click is a `sheetActions` row, and in `renameButtons` it would fire twice.
            renameMenuButton: /** @type {HTMLButtonElement|null} */ ($('designRenameMenuBtn')),
            deleteButton: /** @type {HTMLButtonElement|null} */ ($('designDeleteBtn')),
            sheetAvatar: $('designSheetAvatar'), sheetName: $('designSheetName'), sheetSub: $('designSheetSub'),
        }, { onSelect: selectDesign, onRename }, {
            moreButton: /** @type {HTMLButtonElement|null} */ ($('designMoreBtn')),
            // First focus on the first row that can be USED, asked as the sheet opens (links-app-17): a disabled row
            // takes no focus. (The overlay and `create` share a line: overlay-parity.test.mjs reads them together.)
            sheet:  { overlay: $('designMoreLb'),   create: createLightbox, content: $('designMoreContent'), closeBtn: $('designMoreClose'),
                      initialFocus: /** @type {any} */ (() => /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('#designMoreContent .dm-menu-btn')])
                          .find(b => !b.disabled && b.offsetParent !== null) ?? null) },
            picker: { overlay: $('designPickerLb'), content: $('designPickerContent'), closeBtn: $('designPickerClose'), create: createLightbox },
            sheetActions: [
                [$('dupDesignBtn'), duplicateDesign], [$('designRenameMenuBtn'), onRename], [$('compareBtn'), compare.toggleCompareMode],
                [$('newDesignBtn'), createDesign], [$('importDesignBtn'), () => library?.openImport()], [$('designDeleteBtn'), () => { if (ws.designId) deleteDesign(ws.designId); }],
            ],
        });
        $('compareChips')?.addEventListener('click', e => {
            const nameBtn = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.design-chip-name'));
            if (nameBtn) compare.selectCompareDesign(nameBtn.dataset.id);
        });
        // The empty state's actions. The primary one only SCROLLS: a build fired from an empty card makes a design nobody chose.
        $('linksEmptyNew')?.addEventListener('click',    createDesign);
        $('linksEmptyProposals')?.addEventListener('click', () => $('designPickerBtn')?.click());
        $('linksEmptyGenerate')?.addEventListener('click', () => {
            _openGenerator();
            document.getElementById('generatorCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }
    initDesignPicker();

    /** Repaint the masthead, the sheet and the compare picker from the current state. */
    function renderDesignPicker() {
        const wrap           = document.getElementById('designPickerWrap');
        const compareChipsEl = document.getElementById('compareChips');
        const comparePickerRow = document.getElementById('comparePickerRow');
        const compareBtn     = /** @type {HTMLButtonElement|null} */ (document.getElementById('compareBtn'));
        const dupBtn         = /** @type {HTMLButtonElement|null} */ (document.getElementById('dupDesignBtn'));
        if (!wrap) return;

        wrap.style.display = '';   // always shown: the empty state points at its sheet
        const binBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('designBinBtn'));
        if (binBtn) {
            binBtn.hidden = _bin().length === 0;
            const label = binBtn.querySelector('span:last-child');
            if (label) label.textContent = `Recently deleted (${_bin().length})`;
        }

        header?.render(_headerState());
        // Shut until the designs are in (`listLoading`).
        const moreBtn   = /** @type {HTMLButtonElement|null} */ (document.getElementById('designMoreBtn'));
        if (moreBtn) moreBtn.disabled = listLoading;
        // After a FAILED read nothing may make or open a design (LOAD_FAILED_NO_MAKE): one open takes the empty card's
        // Try again away, and a new one is named against a list that is not there. The ··· rows that make one are off,
        // and so is the picker, whose proposals would open over the card (as the failed card offers none). The picker's
        // lock is the masthead's (`pickerLocked` in `_headerState`), NOT set here: every later `header.render` — the
        // Save buttons' refresh after each edit, the end of `_renderAll` — re-decided the face and switched it back on.
        for (const id of ['newDesignBtn', 'importDesignBtn']) {
            const b = /** @type {HTMLButtonElement|null} */ (document.getElementById(id));
            if (b) b.disabled = loadFailed;
        }

        _renderPrintMasthead();   // which version of the design a printed sheet is — the save row is hidden on paper
        if (dupBtn) dupBtn.disabled = !ws.designId;
        const cmpMode = compare.isCompareMode();
        const cmpId   = compare.getCompareId();
        if (compareBtn) {
            compareBtn.disabled = !ws.design || designs.length + PROPOSAL_ENTRIES.length < 2;
            compareBtn.classList.toggle('compare-active', cmpMode);
            compareBtn.setAttribute('aria-pressed', cmpMode ? 'true' : 'false');
            const lbl = document.getElementById('compareBtnLabel');
            if (lbl) lbl.textContent = cmpMode ? 'Stop comparing' : 'Compare with…';
        }

        if (comparePickerRow) comparePickerRow.hidden = !cmpMode;
        if (cmpMode && compareChipsEl) compareChipsEl.innerHTML = compareChipsHtml([...designs, ...PROPOSAL_ENTRIES], ws.openId, cmpId);
    }


    /** A design action's outcome on the status line ON SCREEN — the save row's, or the empty state's while no design is
     *  open — so a refusal is never silent. `''` is the neutral voice: under way, or queued in this browser.
     *  @param {string} msg @param {'ok'|'err'|''} [kind] @param {boolean} [onSaveRow]  a LOAD's outcome: the design it opens shows it */
    function _designActionStatus(msg, kind = 'err', onSaveRow = !!ws.design) {
        if (onSaveRow) { _saveRowStatus(msg, kind); return; }
        emptyStateStatus(msg, kind);
    }
    // The save row's line (`_saveRowStatus`, its ONE writer) and "Last saved by" (`updateLastSaved`) are painted by
    // link-designer-save-row.js.

    // What a write QUEUED in this browser says, and what an open design says when the server REFUSED it (store rule 6):
    // `QUEUED_SAVE` and `REFUSED_SAVE`, link-designer-action-words.js — never "✓ Saved" for a queued one.

    /** What the kept draft holds while nothing on the page is unsaved: the newest unconfirmed save, or nothing. A clean
     *  hide calls it, and an ANSWERED leave or sign-out — a discard of unsaved edits, and a save is not one. */
    function _keepUnconfirmedOrForget() {
        const newest = queuedSaves.newest();
        if (!newest) { draftSlot.forget(); return; }
        const { written, baseline } = newest.save;
        draftSlot.keep({ design: newest.id }, { patterns: written.patterns, window: written.window ?? null, baseline });
    }

    /**
     * Hear how a write QUEUED in this browser ENDED (store rule 6). `'acked'`: "✓ Saved", the pill drops "in this
     * browser" and the kept copy goes. `'failed'`: unsaved again, on its pre-save baseline, and says so (again on
     * reopening — `_activateDesign`). `'held'` (signed out with it queued): the page is going, the copy stays. A new
     * design, copy or import is numbered and kept like a save (`_keepQueuedCreate`), and heard as its making (rule 7).
     * @param {string} id @param {Promise<string>|undefined} settled @param {number} [seq]
     * @param {boolean} [created]  the write MADE the design: a new design, a copy, an import or a first save
     */
    function _whenQueuedEnds(id, settled, seq, created = seq === undefined) {
        settled?.then((how) => {
            const unmade = queuedSaves.heard(id, how, created);   // asked first: it outlives a later save's answer
            if (!queuedSaves.counts(id, seq) || how === 'held') return;   // a later save of this design answers for it
            queuedIds.delete(id);
            if (how === 'failed' && unmade) { _createRefused(id); return; }
            const open = ws.designId === id;
            const u = how === 'acked' ? null : queuedSaves.refused(id);
            if (how === 'acked') {
                queuedSaves.acked(id);
                // Only over the line the queue left, never over one written since (the save row remembers its last line).
                if (open && saveRowSays() === QUEUED_SAVE) _saveRowStatus('✓ Saved', 'ok');
                if (!ws.dirty) _keepUnconfirmedOrForget();
            } else if (u) {
                if (open) {
                    ws.unsavedOn(u.baseline);
                    updateSaveBtn();
                    _saveRowStatus(REFUSED_SAVE, 'err');
                } else {
                    const name = designs.find(x => x.id === id)?.name;
                    _designActionStatus(queuedRefusedNotOpenLine(name));
                }
            }
            header?.render(_headerState());
        }).catch((err) => console.error('[Link Designer] How a queued write ended could not be shown:', err));
    }

    /** The server REFUSED to make this design, so it holds no document (link-designer-queued-saves.js rule 7): it leaves the list,
     *  and open, it is an UNSAVED design again whose next Save makes it (link-designer.md → Concurrency). @param {string} id */
    function _createRefused(id) {
        const name = designs.find(x => x.id === id)?.name ?? '', open = ws.designId === id && !!ws.design;
        designs = designs.filter(x => x.id !== id);
        if (!open || !ws.design) queuedSaves.refused(id);   // its copy stays kept and marked (rule 4); `ws.design` for the checker
        else {
            queuedSaves.acked(id);   // forgotten: the work is on screen, unsaved, and a hide keeps that copy
            // No name until its first save (header rule 3); the generator table tuned under its dead id comes with it, or
            // the next Save adopted the empty 'unsaved' table and it reopened on the default (shell audit B4).
            _openAsNew(ws.design.patterns, ws.design.window, id);
        }
        renderDesignPicker(); if (open) updateSaveBtn();   // before the line: it clears a dirty design's status
        _designActionStatus(refusedMakeLine(name, open));
    }

    /** The design New blank design or Save a copy as… is making: null, '' while asking, its name in flight. One at a time —
     *  a second press passed the duplicate-name check before the first was in the list (links-app-3). */
    let making = /** @type {string|null} */ (null);

    /**
     * A design New blank design or Save a copy as… made has LANDED. It joins the list, and OPENS only if the page is
     * where the press left it — opened regardless, it replaced every edit made while the server was slow.
     * @param {any} d the entry, already in `designs`
     * @param {{ act: number, before: string, queued: boolean, made: string, settled?: Promise<string> }} o  `made` names it in a sentence
     */
    function _openMade(d, { act, before, queued, made, settled }) {
        if (queued) _keepQueuedCreate(d, settled);
        if (ws.isCurrent(act) && ws.contentKey() === before) {
            _activateDesign(d);
            if (queued) { _designActionStatus(QUEUED_SAVE, ''); _keepUnconfirmedOrForget(); }   // clean now: keep it at once
            return;
        }
        renderDesignPicker();
        _designActionStatus(madeNotOpenedLine({ made, queued, switched: !ws.isCurrent(act) }), queued ? '' : 'ok');
    }

    /**
     * A design MADE only in this browser's queue — New blank design, Save a copy as… (Save mine as new included) or
     * an Import: numbered and kept until the server answers, as a queued save is (link-designer-queued-saves.js rule 1).
     * In a second tab the queue dies with the page, and a copy holds the work moved out of its clean original.
     * @param {{ id: string, patterns: Object, window?: unknown, revision?: number|null, updatedAt?: unknown }} d its entry, in `designs` @param {Promise<string>|undefined} settled
     */
    function _keepQueuedCreate(d, settled) {
        queuedIds.add(d.id);
        const seq = queuedSaves.next();
        queuedSaves.queued(d.id, seq, { patterns: deepCopyPatterns(d.patterns), window: d.window ?? null }, baselineFromEntry(d));
        _whenQueuedEnds(d.id, settled, seq, true);   // `created`: refused, it made nothing (rule 7)
    }

    /** True, and says why, when a typed design name may not be used. @param {string} name @param {string|null} [exceptId] */
    function _designNameRejected(name, exceptId = null) {
        const v = checkDesignName(name, { designs, proposalNames: PROPOSAL_NAMES, exceptId });   // a proposal's name too (links-design-6)
        if (!v.ok) _designActionStatus(v.message || 'That name cannot be used.');
        return !v.ok;
    }

    /** Create a new blank design. */
    async function createDesign() {
        if (loadFailed) { _designActionStatus(LOAD_FAILED_NO_MAKE); return; }   // the list is not in (renderDesignPicker)
        if (listLoading) return;   // nor yet: never resting on the shut ··· button alone (`selectDesign`'s rule)
        if (making !== null) { if (making) _designActionStatus(stillMakingLine(making), ''); return; }
        making = '';
        try {
            // Unsaved work is asked about FIRST: the decision that might cancel the action must not come last.
            // `danger`: it discards the work, so the dialog opens on Cancel and one stray Enter keeps it.
            if (ws.dirty && !await confirmDialog({ ...DISCARD_QUESTION, confirmLabel: 'Create new' })) return;
            const name = (await promptDialog({ title: 'New design', message: 'Name for this design (e.g. “Option A”):', placeholder: 'Option A', maxLength: MAX_DESIGN_NAME, confirmLabel: 'Create' }))?.trim();
            if (!name) return;
            if (_designNameRejected(name)) return;
            making = name;
            _designActionStatus(underWayLine('create', name), '');
            const act = ws.activation, before = ws.contentKey();
            // On the default window; the store arms its baseline from the server, so its FIRST save is guarded too.
            const { id: newId, updatedAt: createdTs, baseline: newBase, queued, settled } = await store.create(
                docPayload({ name, patterns: {}, window: null },
                           { updatedBy: currentUser, updatedAt: serverTimestamp() }));
            const d = liveEntryFrom({ id: newId, name, patterns: {}, window: null }, { updatedAt: createdTs, updatedBy: currentUser, revision: newBase.loadedRevision });
            designs.push(d);
            _sortDesigns();
            _openMade(d, { act, before, queued: !!queued, made: `“${name}”`, settled });
        } catch (err) {
            console.error('[Link Designer] Create design failed:', err);
            _designActionStatus(writeFailureLine(err, { failed: 'Couldn’t create the design', what: 'this change', whereToCheck: 'the design list' }));
        } finally {
            making = null;
        }
    }

    /** Save a copy as…: the LIVE patterns and window, unsaved edits included — "copy what I'm looking at".
     * @param {boolean} [chosen] the designer has just pressed "Save mine as new" (a save that met a deletion or someone else's
     *   version): "goes back to its last save" would ask again about a choice made, or about an original not there. */
    async function duplicateDesign(chosen = false) {
        if (!ws.designId || !ws.design) return;
        if (making !== null) { if (making) _designActionStatus(stillMakingLine(making), ''); return; }
        making = '';
        try {
            // Deliberately NOT "changes will be lost" (`saveCopyQuestion`). Asked before the name, as `createDesign` asks.
            if (ws.dirty && !chosen && !await confirmDialog(saveCopyQuestion(ws.design.name))) return;
            const name = (await promptDialog({ title: 'Save a copy as…', message: 'Name for the copy:', defaultValue: proposeCopyName(ws.design.name || 'Design', designs), maxLength: MAX_DESIGN_NAME, confirmLabel: 'Save copy' }))?.trim();
            if (!name) return;
            if (_designNameRejected(name)) return;
            const design = ws.design;
            if (!design) return;   // the dialogs await: the copy is taken from what is open NOW
            making = name;
            const patterns = deepCopyPatterns(design.patterns);
            // The window too: patterns alone re-base the copy on the standard hours, unnoticed.
            const window = normaliseWindow(design.window);
            _designActionStatus(underWayLine('copy', name), '');
            const act = ws.activation, before = ws.contentKey();
            const { id: dupId, updatedAt: dupTs, baseline: dupBase, queued, settled } = await store.create(
                docPayload({ name, patterns, window },
                           { updatedBy: currentUser, updatedAt: serverTimestamp() }));
            const d = liveEntryFrom({ id: dupId, name, patterns, window }, { updatedAt: dupTs, updatedBy: currentUser, revision: dupBase.loadedRevision });
            designs.push(d);
            _sortDesigns();
            _openMade(d, { act, before, queued: !!queued, made: `The copy “${name}”`, settled });
        } catch (err) {
            console.error('[Link Designer] Duplicate design failed:', err);
            _designActionStatus(writeFailureLine(err, { failed: 'Couldn’t save the copy', what: 'this change', whereToCheck: 'the design list' }));
        } finally {
            making = null;
        }
    }

    /**
     * Rename or Delete pressed for a design that is no longer in `designs`: a list refresh (`mergeListAnswer`) drops a
     * row a colleague binned or removed, while the open working copy keeps its id, so ✎ and Delete stay live — and both
     * once returned without a word (4 Dec 2026). The same sentences as a rename or delete that found it gone
     * itself: binned (its row is in the bin the same refresh read) or removed for good. While it is still on screen,
     * the way to keep it is said too: Save a copy as… takes the working copy. @param {string} id @param {'rename'|'delete'} action
     */
    function _goneFromList(id, action) {
        const binned = _bin().find((/** @type {{ id: string, name?: string, deletedBy?: string }} */ b) => b.id === id) ?? null;
        const open = id === ws.designId;
        const name = String(binned?.name || (open ? ws.design?.name : '') || '').trim() || 'Untitled design';
        const line = action === 'rename' ? renameRefusedLine(name, binned)
            : deleteOutcomeLine(binned ? 'already-deleted' : 'gone', name, binned);
        _designActionStatus(open ? stillOnScreenLine(line) : line);
    }

    /** The list's one order (`byDesignName`), so a create, copy or rename lands where a load would put it. */
    function _sortDesigns() {
        designs.sort(byDesignName);
    }

    /** @param {any} id */
    async function renameDesign(id) {
        const d = designs.find(x => x.id === id);
        if (!d) { _goneFromList(id, 'rename'); return; }
        const name = (await promptDialog({ title: 'Rename design', message: 'New name:', defaultValue: d.name, maxLength: MAX_DESIGN_NAME, confirmLabel: 'Rename' }))?.trim();
        if (!name || name === d.name) return;
        if (_designNameRejected(name, d.id)) return;
        try {
            // A rename moves the revision, or a co-editor's next save silently reverts it; the baseline moves only when
            // nobody else saved since (`baselineFresh`, decided in the store's transaction), or the next save would
            // skip "Someone else saved" over their work.
            const { preBaseline, preRevision } = ws.renameBaseline(id, d);
            const { baselineFresh, updatedAt: renamedAt, revision: renamedRev } = await store.rename(
                { id, name, by: currentUser, preBaseline, preRevision });
            // The list may have been re-read while the rename was out (`_refreshLists` replaces entries), so
            // the entry updated is the LIVE one, not the one captured before the awaits (whole-app review, 24 Nov 2026).
            const live = designs.find(x => x.id === id) ?? d;
            live.name = name;
            ws.renamed(id, name);
            if (baselineFresh) {
                live.updatedBy = currentUser;
                if (renamedAt) { live.updatedAt = renamedAt; delete live.savedAt; }   // server time wins (see recordSave)
                // To the revision the rename COMMITTED, never one a read-back happened to see.
                if (typeof renamedRev === 'number') live.revision = renamedRev;
                if (ws.renameAdvanced(id, live, renamedRev)) updateLastSaved(live.updatedBy, lastSaveTime(live));
            }
            _sortDesigns();
            renderDesignPicker();
            // A rename is quiet, and clears a failed attempt's line: nothing reopens the design to clear it.
            _saveRowStatus('');
        } catch (err) {
            // Binned or removed by somebody else (links-design-5): no retry can rename it, so it leaves the list, as a
            // save that finds it deleted does, and the line says what happened.
            if (/** @type {any} */ (err)?.code === 'deleted-elsewhere') {
                const binned = /** @type {any} */ (err).deletedData ?? null;
                designs = designs.filter(x => x.id !== id);
                if (binned) library.upsertBin(binEntryFromDoc(id, binned));
                renderDesignPicker();
                // Open, it says how to keep the work, as `_goneFromList` does for the same discovery (shell audit B5).
                const line = renameRefusedLine(d.name, binned);
                _designActionStatus(id === ws.designId ? stillOnScreenLine(line) : line);
                return;
            }
            console.error('[Link Designer] Rename failed:', err);
            _designActionStatus(writeFailureLine(err, { failed: 'Couldn’t rename the design', what: 'this change', whereToCheck: 'the design list' }));
        }
    }

    /**
     * A SOFT delete: the design moves to Recently deleted until restored or removed for good
     * (link-designer-deletion.js). The last saved design may go too: the first shortlisted proposal opens in its place.
     * @param {any} id
     */
    async function deleteDesign(id) {
        if (deleting.has(id)) return;
        const d = designs.find(x => x.id === id);
        if (!d) { _goneFromList(id, 'delete'); return; }
        deleting.add(id);
        try { await _deleteDesign(id, d); } finally { deleting.delete(id); }
    }
    /** Designs with a delete under way: one at a time, or a second press binned it twice. @type {Set<string>} */
    const deleting = new Set();
    /** @param {string} id @param {any} d its entry in `designs` */
    async function _deleteDesign(id, d) {
        // A SAVE STILL IN FLIGHT is asked about before any dialog: the design is dirty until it lands, so "Save, then
        // delete" met a `saveChanges` that returns at once, and said "Couldn’t save" of a save that may yet succeed
        // (5 Dec 2026). The same words `selectDesign` uses for a design still saving.
        if (savingKeys.has(id)) { _designActionStatus(stillSavingLine(d.name, 'delete'), ''); return; }
        // UNSAVED WORK IS NOT IN THE BIN, which holds the last SAVED version, so it SAVES first rather than warns:
        // restoring brings back what was on screen. No "delete without saving" — that needs a three-action dialog in
        // overlay.js, and cancelling then switching away already discards.
        if (id === ws.designId && ws.dirty) {
            if (!await confirmDialog(deleteQuestion(d.name, true))) return;
            await saveChanges();
            // The save can end elsewhere — declined, deleted by somebody else, forked into a copy — and then this is
            // not the delete the dialog described.
            if (ws.dirty || ws.designId !== id) {
                _designActionStatus(notDeletedLine(d.name));
                return;
            }
        } else if (!await confirmDialog(deleteQuestion(d.name, false))) return;   // no countdown: the bin is permanent
        try {
            // Said while under way, and checked again when it lands: the designer carries on meanwhile.
            _designActionStatus(underWayLine('delete', d.name), '');
            const before = ws.contentKey();
            const { status: found, deletedData, queued: deleteQueued } = await store.softDelete(id, currentUser);
            designs = designs.filter(x => x.id !== id);
            // A save of it only this browser holds is not unsaved work any more: kept, it came back as "your unsaved changes".
            queuedIds.delete(id); queuedSaves.acked(id);
            if (!ws.dirty) _keepUnconfirmedOrForget();
            // The bin row is what the delete FOUND: binned already, THEIR delete; removed for good, none. Our own has
            // `deletedAt` null until the server resolves it, never a client clock's invented time.
            if (found === 'already-deleted') library.upsertBin(binEntryFromDoc(id, deletedData));
            else if (found !== 'gone') library.addToBin(binEntryFrom(d, currentUser));
            // A delete QUEUED in this browser says so, in the neutral voice, wherever a line is shown (16 Dec 2026).
            const outcome = deleteOutcomeLine(found, d.name, deletedData, { queued: deleteQueued });
            const wasOpen = id === ws.designId;
            const newActive = wasOpen && ws.contentKey() === before ? (firstNotSaving() ?? PROPOSAL_ENTRIES[0] ?? null) : null;
            // Compare ends if the deleted design was compared, fewer than two are left, the next design IS the compared
            // one, or the open design went with nothing in its place. A comparison on ANOTHER design is the designer's
            // own, and stays.
            const cmpId = compare.getCompareId();
            if (id === cmpId || designs.length + PROPOSAL_ENTRIES.length < 2 || (newActive && newActive.id === cmpId) || (wasOpen && !newActive)) {
                compare.resetCompare();
            }
            if (newActive) {
                _activateDesign(newActive);
                // Our own delete needs no line; one that found it already gone is news, and so is a proposal in its place.
                if (found !== 'deleted') _designActionStatus(outcome, '');
                else if (isProposalId(newActive.id)) _designActionStatus(proposalInPlaceLine(outcome, designs), deleteQueued ? '' : 'ok');
                else if (deleteQueued) _designActionStatus(outcome, '');
                return;
            }
            // Edited while its delete was in flight: the edits stay, as an unsaved NEW design.
            if (wasOpen && ws.design) _openAsNew(ws.design.patterns, ws.design.window);
            _renderAll();
            _designActionStatus(wasOpen ? editedWhileDeletedLine(outcome) : outcome, wasOpen || found !== 'deleted' || deleteQueued ? '' : 'ok');
        } catch (err) {
            console.error('[Link Designer] Delete failed:', err);
            _designActionStatus(writeFailureLine(err, { failed: 'Couldn’t delete the design', what: 'this change', whereToCheck: 'the design list' }));
        }
    }

    /** Switch design, asking first if dirty. @param {any} id */
    async function selectDesign(id) {
        if (id === ws.designId || (id === ws.proposalId && !ws.designId)) return;
        // The list is not in: an open design (a proposal included) would hide the failed card's Try again, and is
        // refused here as well as by the shut picker face (`pickerLocked`), so the rule never rests on a button alone.
        if (loadFailed) { renderDesignPicker(); _designActionStatus(LOAD_FAILED_NO_MAKE); return; }
        // Not while its save is in flight, and before anything is asked: its entry still holds the version from BEFORE
        // the save, and the next save met that save as somebody else's — "This design changed", in your own name (Nov 2026).
        const saving = savingKeys.has(id) ? designs.find(x => x.id === id) : null;
        if (saving) { renderDesignPicker(); _designActionStatus(stillSavingLine(saving.name, 'open'), ''); return; }
        // A switch that does NOT happen must put the picker back (link-designer-design-header.js's render).
        if (ws.dirty && !await confirmDialog({ ...DISCARD_QUESTION, confirmLabel: 'Switch' })) { renderDesignPicker(); return; }
        const d = designs.find(x => x.id === id) ?? PROPOSAL_ENTRIES.find(x => x.id === id);
        if (!d) { renderDesignPicker(); return; }
        if (id === compare.getCompareId()) compare.resetCompare();
        _activateDesign(d);
    }

    // The ONE way the working copy is replaced is `ws.open` (link-designer-working-state.js); the caller renders (`_renderAll`).
    /** Draw everything the working copy feeds: the masthead, the grid (and the Coverage card with it), the paint bar,
     *  the checks, compare mode and the Save buttons. */
    function _renderAll() { renderDesignPicker(); renderGrid(); renderBrushBar(); renderDesignChecks(); compare.renderCompare(); updateSaveBtn(); }

    /** Open a saved design or a proposal, clean. @param {any} d */
    function _activateDesign(d) {
        if (!d) return;
        ws.open(d);
        // A prior design's "✓ Saved" or "Save failed" is not this design's: updateSaveBtn clears it only while dirty.
        _saveRowStatus('');
        dearmBrush();
        _renderAll();
        updateLastSaved(d.updatedBy, lastSaveTime(d));
        refreshGenTargetsForDesign();   // targets are per design
        // ITS LAST SAVE WAS REFUSED (store rule 6): the entry holds what the server does not, so it opens unsaved, on the
        // baseline from before that save.
        const refused = queuedSaves.get(ws.designId);
        if (refused?.failed) {
            ws.unsavedOn(refused.baseline);
            updateSaveBtn();
            _saveRowStatus(REFUSED_SAVE, 'err');
        }
    }

    /**
     * A kept draft back as the UNSAVED working copy (unsaved-draft.js), on its own design with the baseline it was
     * edited against, so a colleague's save since still asks; a design gone from the list, or never saved, comes back
     * as a new one, which Save names. @param {any} kept
     */
    function restoreDraft(kept) {
        const entry = [...designs, ...PROPOSAL_ENTRIES].find(x => x.id === kept.scope.design);
        const patterns = normalisePatterns(kept.data.patterns), window = normaliseWindow(kept.data.window);
        if (entry) {
            _activateDesign(entry);
            ws.restoreDraft(patterns, window, draftBaseline(kept.data.baseline));   // on the copy `_activateDesign` just made
        } else _openAsNew(patterns, window);
        _renderAll();
    }

    /** A kept draft its design now holds exactly is not unsaved work — a queued save that landed (link-designer-queued-saves.js
     *  rule 6). @param {any} kept */
    const _draftStillUnsaved = (kept) => stillUnsaved(kept, [...designs, ...PROPOSAL_ENTRIES].find(x => x.id === kept.scope.design));

    /**
     * The working copy as a NEW unsaved design: work whose design is not in the list (a draft of one never saved or
     * since deleted, edits made while its delete was in flight). Nothing may go on describing the design it came from —
     * its "Last saved by" and its generator table both stayed behind once. The caller renders.
     * @param {any} patterns @param {any} window
     * @param {string|null} [tableFrom]  a design whose generator table comes WITH the work: a create the server refused,
     *   whose tuning moved to its id when it was queued (`targets.adopt`). Otherwise the new design's own table shows.
     */
    function _openAsNew(patterns, window, tableFrom = null) {
        ws.open(null, { copy: { id: null, name: '', patterns, window } });
        if (tableFrom) targets.adopt(tableFrom);   // after `open`: it copies onto the now-unsaved design's key
        compare.resetCompare();
        updateLastSaved(null, null);
        refreshGenTargetsForDesign();
    }

    // ── CUSTOM SHIFT TIMES ──

    /**
     * A Custom… shift time for the paint bar and the cell sheet: the tidy time, or null. A REFUSED time says so in
     * `customShiftRefusal`'s words — closing as a Cancel, it read as the app losing input.
     * @param {string} message @param {string} [defaultValue]
     */
    async function askCustomShift(message, defaultValue = '') {
        const raw = await promptDialog({ title: 'Custom shift', message, defaultValue, placeholder: '06:00-14:00', confirmLabel: 'Set' });
        if (raw === null || !raw.trim()) return null;   // cancelled, or nothing typed: nothing to explain
        const typed = normaliseCustomShift(raw);
        if (!typed) _designActionStatus(customShiftRefusal(raw));
        return typed;
    }

    // ── GRID ──

    /** Open the Build a link card in code, chevron and ARIA included: `initCardCollapse` syncs `aria-expanded` only on a
     *  real click, and one of two call sites once left it "false" over an open card. */
    function _openGenerator() {
        const body    = document.getElementById('generatorBody');
        const chevron = document.getElementById('generatorChevron');
        if (body && !body.classList.contains('open')) body.classList.add('open');
        if (chevron) {
            chevron.classList.add('open');
            chevron.setAttribute('aria-expanded', 'true');
        }
    }

    // The grid on screen, and what a cell press MEANS (link-designer-grid.js); the working copy and `dirty` stay here.
    const designGrid = createDesignGrid({
        getDesign: () => ws.design,
        markEdited: () => { ws.markDirty(); updateSaveBtn(); },
        // FOUR empty states, and only the last two may offer to make a design (`emptyStateFor`, link-designer-design-load.js).
        describeEmpty: () => emptyStateFor({ listLoading, loadFailed, binnedOnLoad, binSize: _bin().length, loading: LOADING_COPY }),
        isComparing: () => compare.isCompareMode(),
        brushBar, askCustomShift, customPrompt: CUSTOM_SHIFT_PROMPT, shiftOptions: buildShiftOptions,
        renderCoverageCard, renderDesignChecks, renderSummary, openGenerator: _openGenerator,
        say: msg => _designActionStatus(msg),   // a pick refused because the design changed under its sheet (grid rule 9)
    });
    function renderGrid() { designGrid.render(); }

    // ── BUILD THE LINK ──

    const targets = createTargetPanel({
        getActiveDesignId: () => ws.openId,   // a proposal's tuning is its own
        currentUser,
        isAdmin,
        sessionReady,
        buildShiftOptions,
        defaultSlotTime: EARLY_SHIFTS[0] || '06:20-14:20',
    });
    const refreshGenTargetsForDesign = targets.refreshForDesign;
    // The press itself is link-designer-build-button.js's; what it does to the working copy is here.
    initBuildButton({
        targets,
        isLoading: () => listLoading,
        loadFailed: () => loadFailed,
        getDesign: () => ws.design,
        getProposalId: () => ws.proposalId,
        isDirty: () => ws.dirty,
        getActivation: () => ws.activation,   // the press refuses if the design its question named was replaced
        actionStatus: _designActionStatus,
        applyBuilt: (final, asNew) => {
            if (asNew || !ws.design) {
                // A proposal is not yours to overwrite: a NEW unsaved design, named on its first save — built from the
                // table on screen, which comes with it. `open` with a copy leaves it dirty.
                const from = ws.openId;
                ws.open(null, { copy: { id: null, name: '', patterns: final, window: ws.design?.window } });
                targets.adopt(from);
            } else {
                // Lines past the rotation an older, longer design holds are kept, as its notice promises (rule 6).
                ws.edit(d => ({ ...d, patterns: withSurplusLines(final, d.patterns, ROTATING_LINES) }));
            }
            compare.resetCompare();
            dearmBrush();
            _renderAll();
        },
    });

    // ── SAVE / LOAD ──

    /** Both Save buttons, label and state, are the masthead's; a dirty design's old status line goes. */
    function updateSaveBtn() {
        header?.render(_headerState());
        if (ws.dirty) _saveRowStatus('');
    }

    /** Build the print-only masthead: which design, which version, printed when — stamped on every prepare, so a page
     *  left open for a week cannot print yesterday's date on today's sheet. */
    function _renderPrintMasthead() {
        const el = document.getElementById('printDesignName');
        if (!el) return;
        const design = ws.design;
        if (!design) { el.textContent = ''; return; }
        const entry = designs.find(x => x.id === ws.designId);
        // The provenance is the SAVED entry's and the grid the LIVE one's; the lines are link-designer-print-masthead.js's.
        el.innerHTML = printMastheadHtml({
            name: design.name, staffedWindow: design.window,
            proposal: ws.proposalId ? { ref: proposalById(ws.proposalId)?.ref ?? '' } : null,
            savedBy: entry?.updatedBy, savedAt: lastSaveTime(entry), dirty: ws.dirty, now: new Date(),
            patterns: design.patterns,   // the masthead reads the highest line, as the screen's notice does
            queued: !!ws.designId && queuedIds.has(ws.designId),   // the pill's own reading (`_headerState`)
        });
    }
    // Every disclosure opened for paper, the masthead stamped on every prepare, and the page put back however the
    // print ends — the reader's next touch, key or scroll included, because iOS sends no `afterprint` (link-designer-print.js).
    const printPrep = createPrintPrep({ stamp: _renderPrintMasthead });
    document.getElementById('linksPrintBtn')?.addEventListener('click', () => {
        // In a home-screen app on iOS 27 `window.print()` does nothing, so the tap explains and offers Safari.
        // Prepared only when a print will follow: the restore waits on events a print that never happens never sends.
        printOrExplain({ print: () => printPrep.printNow(() => window.print()), explain: () => explainNoPrint(confirmDialog) });
    });

    async function saveChanges() {
        const btns   = _saveBtns();
        if (!ws.design || savingHere()) return;
        // Nothing is saved against a list that never loaded: a first save's name is checked against `designs`, which
        // is empty, and every write's outcome is recorded on an entry that is not there (LOAD_FAILED_NO_MAKE).
        if (loadFailed) { _designActionStatus(LOAD_FAILED_NO_MAKE); return; }
        // A design gets its name at its FIRST save (header rule 3), asked before "Saving…": a cancel is not a failure.
        /** The name an unsaved design had before this press named it — a proposal's own, or none — so a first save
         *  that fails can put it back. `undefined` while this press named nothing. @type {string|undefined} */
        let nameBefore;
        if (!ws.designId) {
            const name = (await promptDialog({ ...nameFirstSavePrompt(ws.proposalId
                ? proposalCopyName(/** @type {any} */ (proposalById(ws.proposalId)), designs) : proposeNewDesignName(currentUser, designs)),
            maxLength: MAX_DESIGN_NAME }))?.trim();
            if (!name) return;
            if (_designNameRejected(name)) return;
            nameBefore = ws.nameFirstSave(name);
        }
        // WHAT THIS SAVE IS FOR, fixed before the first await: the page moves on while it is in flight, and a result
        // applied to what is then on screen called unwritten edits saved and put this id on another design. `written`
        // is filled INSIDE the write (a transaction may run it twice), so it is the payload that went.
        const dsn = /** @type {NonNullable<typeof ws.design>} */ (ws.design), savingId = ws.designId, act = ws.activation;
        const here = () => ws.isCurrent(act);
        // Which save this is, and the baseline a kept copy of it is restored onto if the server never hears of it.
        const seq = queuedSaves.next(), before = ws.baseline();
        // The baseline the store checks against, read at EACH call (link-designer-working-state.js ordering 2).
        const checkedAgainst = () => { const b = ws.baseline(); return { baseline: b.loadedUpdatedAt, loadedRevision: b.loadedRevision, baselineUnknown: b.baselineUnknown }; };
        /** @type {any} */ let written = null;
        const buildDoc = () => {
            written = { patterns: deepCopyPatterns(dsn.patterns), window: normaliseWindow(dsn.window) };
            return docPayload({ ...dsn, ...written }, { updatedBy: currentUser, updatedAt: serverTimestamp() });
        };
        /**
         * A write landed: record it, and clear `dirty` only if nothing was edited since it was built. A QUEUED one
         * clears `dirty` too (a re-save would queue a duplicate) but never says the server has it, and its copy is kept
         * until the server answers (store rule 6): a second tab's queue dies with the page.
         */
        const landed = (/** @type {string} */ id, /** @type {any} */ base, /** @type {any} */ updatedAt, queued = false, /** @type {Promise<string>|undefined} */ settled = undefined) => {
            const entry = designs.find(x => x.id === id);
            recordSave(entry, written, currentUser, updatedAt, base.loadedRevision);
            if (queued) {
                queuedIds.add(id);   // what the masthead's pill says (links-app-4)
                queuedSaves.queued(id, seq, written, before);
                _whenQueuedEnds(id, settled, seq, !savingId);   // a FIRST save made the design: refused, it made nothing
            } else { queuedIds.delete(id); queuedSaves.confirmed(id); }
            const same = ws.saveLanded(act, base, written);
            if (same === null) return;   // the page has moved on
            if (same) _keepUnconfirmedOrForget();   // saved: no unsaved copy — but one only queued is kept until it lands
            updateSaveBtn();
            _saveRowStatus(same ? (queued ? QUEUED_SAVE : '✓ Saved') : savedButLaterLine(queued), queued ? '' : 'ok');
            updateLastSaved(currentUser, lastSaveTime(entry) ?? new Date());
        };
        const key = savingId ?? 'unsaved';   // see savingKeys
        savingKeys.add(key);
        for (const b of btns) { b.disabled = true; b.textContent = 'Saving…'; }
        header?.render(_headerState());
        _saveRowStatus('Saving…');

        try {
            await sessionReady;

            if (!savingId) {
                // A first save is the store's one create, so its baseline is armed as every other new design's is.
                const tunedUnder = ws.proposalId;   // a proposal saved as a design: its table comes with it
                const created = await store.create(buildDoc());
                designs.push(liveEntryFrom({ id: created.id, name: dsn.name, ...written },
                    { updatedAt: created.updatedAt, updatedBy: currentUser, revision: created.baseline.loadedRevision }));
                _sortDesigns();
                // The targets tuned while it had no id of its own come with it.
                if (ws.adoptCreated(act, created.id)) targets.adopt(tunedUnder);
                landed(created.id, created.baseline, created.updatedAt, !!created.queued, created.settled);
                renderDesignPicker();
                return;
            }

            // The compare-and-set is the store's (link-designer-design-store.js); what is here is the conversation with the designer.
            // Your OWN name is another tab or device, or an unchecked rename (`overwriteQuestion`, link-designer-action-words.js).
            const confirmOverwrite = (/** @type {{by:string, at:any}} */ c) => confirmDialog(overwriteQuestion(c, currentUser));
            // Not "Refreshing the page would discard them": a hidden page keeps unsaved work (keepDraftWhenHidden).
            const markNotSaved = () => {
                updateSaveBtn();
                _saveRowStatus(NOT_SAVED_STILL_HERE, 'err');
            };
            // A refused save is news about the LIST: re-read it, or compare and reopening show the designer's own old copy as
            // the colleague's. An edited working copy keeps its baseline, so a later Save still asks.
            const refreshAfterRefusal = () => _refreshLists().then(() => {
                const entry = here() ? designs.find(x => x.id === savingId) : null;
                if (entry) updateLastSaved(entry.updatedBy, lastSaveTime(entry));
            }).catch((/** @type {any} */ err) => console.error('[Link Designer] Refreshing the list after a refused save failed:', err));
            // Deleted by a colleague while open: never overwritten, which would undo their delete unseen. Out of the
            // live list, even when the page has moved on, and the work offered as a NEW design.
            const dropDeleted = (/** @type {any} */ data) => {
                designs = designs.filter(x => x.id !== savingId);
                // Upserted: after "Not now" each further Save lands here again.
                if (data) library.upsertBin(binEntryFromDoc(savingId, data));
                renderDesignPicker();
            };
            const deletedElsewhere = async (/** @type {any} */ data) => {
                markNotSaved();
                refreshAfterRefusal();   // asked BEFORE the drop, so an answer that has not heard of the delete cannot list it again
                dropDeleted(data);
                if (await confirmDialog(deletedElsewhereQuestion(data))) await duplicateDesign(true);
                return true;
            };

            // Declining is never a dead end: keep both. Worded like the dialog it answers, and its "Save mine as new"
            // is the choice made, so the copy asks nothing more.
            const declineOrFork = async (/** @type {any} */ c) => {
                markNotSaved();
                refreshAfterRefusal();
                if (await confirmDialog(keepBothQuestion(c, currentUser))) await duplicateDesign(true);
            };

            // The protocol is the store's, which never asks; what to ASK, and what to do with the answer, is here.
            const res = await store.save({
                id: savingId,
                buildPayload: buildDoc,
                ...checkedAgainst(),
                currentUser,
            });

            if (res.status === 'deleted-elsewhere' && queuedSaves.neverMade(savingId)) return;   // never MADE, not deleted: already said
            // Nothing written, and another design is open: the conversation below would act on THAT one.
            if (!here() && (res.status === 'conflict' || res.status === 'deleted-elsewhere')) {
                refreshAfterRefusal();   // so "Open it to check" opens the version it changed to; asked before the drop, as in deletedElsewhere
                if (res.status === 'deleted-elsewhere') dropDeleted(res.deletedData);
                _designActionStatus(notSavedMovedOnLine(dsn.name, res.status));
                return;
            }
            if (res.status === 'deleted-elsewhere') { await deletedElsewhere(res.deletedData); return; }
            if (res.status === 'conflict') {
                // CONSENT IS PER VERSION: a save made while the question sat open is asked about in turn, a
                // bounded number of times.
                let pending = res.conflict;
                for (let round = 0; ; round++) {
                    if (!await confirmOverwrite(pending)) { await declineOrFork(pending); return; }
                    const forced = await store.save({
                        id: savingId, buildPayload: buildDoc,
                        ...checkedAgainst(), currentUser,
                        forcing: true,
                        // Both: `rev` is exact, `at` the fallback for a design with no revision yet.
                        forceAgainstRev: pending?.rev ?? null,
                        forceAgainstUpdatedAt: pending?.at?.toMillis?.() ?? null,
                    });
                    if (forced.status === 'deleted-elsewhere') { await deletedElsewhere(forced.deletedData); return; }
                    if (forced.status === 'conflict') {
                        if (round >= 2) { await declineOrFork(forced.conflict); return; }
                        pending = forced.conflict;
                        continue;
                    }
                    landed(savingId, forced.baseline, forced.updatedAt, forced.status === 'queued', forced.settled);
                    break;
                }
            } else {
                landed(savingId, res.baseline, res.updatedAt, res.status === 'queued', res.settled);
            }
        } catch (err) {
            console.error('[Link Designer] Save failed:', err);
            // Unsaved, unless the page has moved on. A FIRST SAVE THAT FAILED MADE NOTHING, SO IT NAMED NOTHING (header
            // rule 3): a name left on the working copy showed over a design never saved, and the next Save offered a
            // different one. The queued-then-refused path does the same (`_createRefused`).
            const nameRestored = ws.saveFailed(act, dsn, nameBefore);
            if (nameRestored !== null) {
                if (nameRestored) header?.render(_headerState());
                // Signed out mid-save: an online transaction may or may not have landed, so say check, and keep it unsaved.
                _saveRowStatus(writeFailureLine(err, { failed: 'Not saved', what: 'this save', whereToCheck: 'the design', more: 'Your changes are still here.' }), 'err');
            }
        } finally {
            savingKeys.delete(key);
            header?.render(_headerState());   // not updateSaveBtn: that would wipe the status just written
        }
    }

    // Every design read and write, with its Firebase handles passed in so the interleavings are testable.
    const store = createDesignStore({
        db, doc, getDoc, setDoc, getDocs, runTransaction,
        serverTimestamp, deleteField, designsCol: DESIGNS_COL,
        withClaimRetry: writeWithClaimRetry,
        getDocFromCache,   // offline, plain getDoc cannot tell "removed for good" from "never held" (links-design-12)
        ownWritesSent: (refs) => whenOwnWritesSentFor(refs),   // its own queued saves to that design before any transaction (store rule 5)
    });
    library = createDesignLibrary({
        store, currentUser,
        getDesigns: () => designs,
        addDesign: (d) => { designs.push(d); _sortDesigns(); },
        activate: _activateDesign,
        isDirty: () => ws.dirty,
        loadFailed: () => loadFailed,
        isLoading: () => listLoading,   // nor while the list is still coming (the library's `openImport`)
        activeId: () => ws.designId,   // Keep only the shortlist warns only when the open design moves (links-design-10)
        markQueued: (id, settled) => {   // an import queued in this browser: kept like any queued create (`_keepQueuedCreate`)
            const d = designs.find(x => x.id === id);
            if (d) _keepQueuedCreate(d, settled); else { queuedIds.add(id); _whenQueuedEnds(id, settled, undefined, true); }
        },
        hasOpenDesign: () => !!ws.design,
        renderPicker: renderDesignPicker,
        refreshLists: _refreshLists,
        actionStatus: _designActionStatus,
        getHeader: () => header,
        // Keep only the shortlist: moved designs leave the list, and an open one gives way to the next or to the first
        // proposal — unless EDITED while the moves ran, when the edits stay as a new design. Compare is reset, so the
        // page is redrawn either way.
        snapshot: () => ({ act: ws.activation, before: ws.contentKey() }),
        removeDesigns: (/** @type {Set<string|null>} */ ids, /** @type {any} */ mark) => {
            designs = designs.filter(d => !ids.has(d.id));
            compare.resetCompare();
            const edited = ids.has(ws.designId) && ws.dirty && !!ws.design && !!mark && (!ws.isCurrent(mark.act) || mark.before !== ws.contentKey());
            if (edited && ws.design) _openAsNew(ws.design.patterns, ws.design.window);
            if (ids.has(ws.designId) && !edited) _activateDesign(firstNotSaving() ?? PROPOSAL_ENTRIES[0]);
            else _renderAll();
            return edited;
        },
    });

    const binFailed = new Set();   // old-length designs whose move to the bin FAILED this visit — shown live
    const binMoves = new Set();    // old-length designs whose move STARTED and has not failed or been skipped
    /** Re-read and repaint the LISTS, never `loadDesigns`, which rebuilt the working copy over unsaved edits. */
    async function _refreshLists() {
        // The answer is older than the page, so it is applied only to the rows the page left alone (`mergeListAnswer`).
        const listed = new Map(designs.map(d => [d.id, listRowSig(d)]));
        const binnedThen = new Map(library.binList().map((/** @type {any} */ b) => [b.id, listRowSig(b)]));
        const openId = ws.designId, act = ws.activation;
        try {
            // The load's own split, but the bin shows only a move this page started.
            const { docs, fromCache } = await store.loadAll();
            const split = splitDesignDocs(docs, { binOld: binOldOnRefresh(binMoves), currentUser });
            // A cached answer holding no live design cannot say the list is empty: applied, it would empty the picker.
            if (readCannotAnswer(fromCache, split)) console.warn('[Link Designer] List refresh skipped: a cached read holds no live design');
            else _applyListAnswer(split, listed, binnedThen, openId, act);
        } catch (err) { console.error('[Link Designer] List refresh failed:', err); }
        renderDesignPicker(); library.renderBinList(); compare.renderCompare();
    }
    /** @param {{ named: any[], binned: any[] }} split @param {Map<string, string>} listed @param {Map<string, string>} binnedThen
     *  @param {string|null} openId @param {number} act  the open design and the activation when the read went out */
    function _applyListAnswer({ named, binned }, listed, binnedThen, openId, act) {
        // A save only this browser has — queued, or refused and kept (link-designer-queued-saves.js rule 4) — keeps its row.
        designs = mergeListAnswer(designs, named, listed, (id) => !!queuedSaves.get(id)); _sortDesigns();
        library.setBin(sortByDeleted(mergeListAnswer(library.binList(), binned, binnedThen)));
        // A CLEAN open design follows a newer save of it: the masthead and printed sheet read the entry, so a grid left
        // on the older version went out under the colleague's name. Edited, it stays on its own baseline, so its next
        // Save still asks.
        if (!openId || !ws.isCurrent(act) || ws.dirty || savingKeys.has(openId)) return;
        const entry = designs.find(x => x.id === openId);
        if (entry && listRowSig(entry) !== listed.get(openId)) _followEntry(entry);
    }

    /** The open design becomes its entry's version, baseline included — nothing on it is unsaved. @param {any} entry */
    function _followEntry(entry) {
        ws.follow(entry);
        updateLastSaved(entry.updatedBy, lastSaveTime(entry));
        renderGrid(); renderBrushBar(); renderDesignChecks(); updateSaveBtn();
    }

    /** Bin the old-length designs, each re-checked in a transaction (`binIfStill`), never from a cached read and never
     *  queued; a restore or purge of one waits for its move (`trackBinMove`). Said at once. @param {string[]} ids */
    function _binPre26(ids) {
        binnedOnLoad = ids.length;
        if (!ids.length) return;
        let failed = 0, said = '';
        // A move that ends late re-says the line — but an EMPTY one clears only its own earlier line, never a status
        // written since ("Not saved — …"), which it used to wipe (shell audit B6).
        const say = () => {
            const { msg, kind } = oldLengthBinLine(binnedOnLoad, failed);
            if (msg || (said && saveRowSays() === said)) _designActionStatus(msg, kind, true);
            said = msg;
        };
        say();
        // Settled OUTSIDE the bin: stop claiming it, and an empty page opens it, as a load would.
        const backInList = () => { binnedOnLoad--; _refreshLists().then(() => { if (!ws.design && !loadFailed) _activateDesign(firstNotSaving()); say(); }); };
        for (const id of ids) {
            binMoves.add(id);   // a refresh now shows it in the bin too, until the move says otherwise
            library.trackBinMove(id, store.binIfStill(id, currentUser, isPre26Design)
                .then((/** @type {string} */ r) => { if (r === 'skipped') { binMoves.delete(id); backInList(); } })   // restored or redrawn since: show it live
                // A FAILED move leaves it live: shown in the bin, its Restore blamed a colleague.
                .catch((/** @type {any} */ err) => { console.error('[Link Designer] Binning an old-length design failed:', err); binMoves.delete(id); binFailed.add(id); failed++; backInList(); }));
        }
    }

    /** Load every named design (the store's `loadAll`, which says whether the cache answered). The pre-multi-design
     *  `combined-28` grid has no name, so it is read past like any other unnamed document: its one-time migration needed
     *  a collection that had never held a design, which has not been true since Sep 2026, and it was retired with nothing
     *  left to migrate (link audit, 16 Dec 2026). */
    async function loadDesigns() {
        listLoading = true;
        loadFailed = false;
        /** @type {any} */ let open = null;   // what the working copy becomes once the list is in
        try {
            await sessionReady;
            const { docs, fromCache } = await store.loadAll();
            // What the answer MEANS is link-designer-design-load.js's: an empty cached one is the FAILED state (links-app-5).
            const split = splitDesignDocs(docs, { binOld: binOldOnLoad(fromCache, binFailed), currentUser });
            if (readCannotAnswer(fromCache, split)) throw new Error('a cached read holds no live design, so whether any exist is unknown');
            const { named, binned, toBin } = split;
            _binPre26(toBin);

            named.sort(byDesignName);   // auto-ids come back in random order
            designs = named;
            library.setBin(sortByDeleted(binned));   // the bin is PERMANENT: nothing here deletes anything (link-designer-deletion.js)
            // The design (or proposal) open last visit, else the first saved one; nothing saved opens nothing.
            open = designToOpen(designs, PROPOSAL_ENTRIES, lsGet(ACTIVE_KEY));
        } catch (err) {
            console.error('[Link Designer] Load failed:', err);
            loadFailed = true;
        }
        // Replaced HERE, after the awaits, so `activation` moves only when the page really moves on (links-app-1).
        ws.open(open, { remember: !!open });
        if (open) updateLastSaved(open.updatedBy, lastSaveTime(open));
        listLoading = false;
        const genErr = document.getElementById('genError');
        // Neither "still loading" nor "the load failed" is true once a load has landed.
        if (genErr?.textContent === STILL_LOADING || genErr?.textContent === LOAD_FAILED_NO_MAKE) genErr.textContent = '';
        _renderAll();
        refreshGenTargetsForDesign();   // the open design's remembered generator targets
    }

    // Figures the static markup carries, stamped from their constants so the HTML cannot go stale: the rotation length
    // (fifteen prose copies of an old one once did), the minimum rest in the line-order note, a cover week's duties.
    for (const el of document.querySelectorAll('.js-rotating-lines')) el.textContent = String(ROTATING_LINES);
    for (const el of document.querySelectorAll('.js-min-rest-hours')) el.textContent = String(MIN_REST_MINUTES / 60);
    for (const el of document.querySelectorAll('.js-spare-worked-days')) el.textContent = String(SPARE_WORKED_DAYS);
    for (const el of document.querySelectorAll('.js-cover-week-run')) el.textContent = String(SPARE_WORKED_DAYS + 1);
    // A cover week is a whole line, so one line at least is left to work.
    document.getElementById('genSpareLines')?.setAttribute('max', String(ROTATING_LINES - 1));
    document.getElementById('objLongTarget')?.setAttribute('max', String(ROTATING_LINES));

    initCardCollapse('linksGridToggleHeader', 'linksGridBody',  'linksGridChevron');
    initCardCollapse('generatorToggleHeader', 'generatorBody',  'generatorChevron');
    initCardCollapse('coverageToggleHeader',  'coverageBody',   'coverageChevron');
    initCardCollapse('checksToggleHeader',    'checksBody',     'checksChevron');

    for (const b of _saveBtns()) b.addEventListener('click', saveChanges);

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && brushBar.armed() !== null) dearmBrush();
    });

    // ── UNSAVED WORK ──
    warnOnUnload(() => ws.dirty);
    // The exits nothing can ask about — iOS discarding a hidden page, a swipe back — keep the working copy and
    // baseline, offered on the next load. Edits on top of a save only this browser holds keep that save's earlier
    // baseline, as the server may never get it. ONE slot: unsaved edits win it over another design's queued save.
    keepDraftWhenHidden(() => ws.dirty && !!ws.design, {
        keep: () => draftSlot.keep({ design: ws.openId }, { patterns: ws.design?.patterns, window: ws.design?.window ?? null,
            baseline: queuedSaves.get(ws.designId)?.baseline ?? ws.baseline() }),
        forget: _keepUnconfirmedOrForget,
    });

    // A drawer link or the About panel's Operations link asks first, with the shared question (links-app-18).
    askBeforeLeavingByDrawer(() => ws.dirty);

    // ── ABOUT, TIPS AND ORIENTATION ── About, the header logo's leave and the orientation panel are
    // link-designer-orientation.js's; the orientation panel NEVER expires (link-designer.md → The page).
    const about = initLinksAbout({ currentUser, isAdmin, isDirty: () => ws.dirty });
    openAboutLightbox = about.open;

    initTipsLightbox(CARD_TIPS);   // the `?` panels; the content is link-designer-tips.js

    initLinksWelcome({ closeAbout: about.close });

    // The error reporter, the usage and latency counts and the forced set-password step are the start-up's (page-start.js).

    // ── BOOT ──
    // A kept draft is offered once the list is in, never over a FAILED load: its design is not there to restore onto.
    const openDesigns = () => loadDesigns().then(() => { if (!loadFailed) return draftSlot.offer({ ask: confirmDialog, apply: restoreDraft, unsaved: _draftStillUnsaved }); })
        .catch((err) => console.error('[Link Designer] The unsaved-changes offer failed:', err));
    // A failed load's "Try again" (links-app-5): back to loading, then the same read. A failed load opened nothing.
    document.getElementById('linksEmptyRetry')?.addEventListener('click', () => {
        listLoading = true;
        renderDesignPicker();
        renderGrid();
        openDesigns();
    });
    openDesigns();

}

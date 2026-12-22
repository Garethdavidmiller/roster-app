// @ts-check
/**
 * link-designer-design-library.js — the Link Designer's design LIBRARY: the import panel and the Recently deleted bin.
 *
 * ── WHY THIS IS ITS OWN MODULE ─────────────────────────────────────────────────────────────────
 *
 * Managing the COLLECTION of designs, apart from EDITING the open one. The halves share little: the library needs the
 * live designs to check a name, a way to add and open one, and whether leaving the open design would lose work. That is
 * the whole of `ctx`, and keeping it small is the point — a split passing dozens of callbacks only moves the coupling
 * into a parameter list.
 *
 * ── WHAT THIS MODULE OWNS ──────────────────────────────────────────────────────────────────────
 *
 * The BIN LIST (`bin`, read through `binList()`, replaced through `setBin()`), the automatic moves still in flight
 * (`trackBinMove` — a restore or purge of a design whose move has not landed waits for it), restore and permanent
 * removal, and the import panel's check-then-save flow. Every Firestore write goes through the design store
 * (link-designer-design-store.js) and every rule through its own module (link-designer-import.js,
 * link-designer-deletion.js, link-designer-design-naming.js) — this file is the panels.
 *
 * And "KEEP ONLY THE SHORTLIST" — the admin's one-off move of every older saved design to the bin, leaving the built-in
 * read-only shortlist. Its ··· More row is wired here like the bin's, so the coordinator lends one hook. Rules:
 * link-designer-shortlist.js; each move is the store's `binIfStill`.
 *
 * ── WHAT STAYS IN link-designer-app.js, AND WHY ────────────────────────────────────────────────────────
 *
 * Rename, duplicate and delete: each changes the OPEN design's concurrency baseline (`loadedRevision`,
 * `loadedUpdatedAt`) or unsaved state, so moving them would export the editor's state — the reverse of this boundary.
 */

import { escapeHtml } from './html-utils.js';
import { rolesFor } from './auth-policy.js';
import { serverTimestamp } from './firebase-client.js';
import { createLightbox, confirmDialog } from './overlay.js';
import { DISCARD_QUESTION } from './page-session.js';
import { checkName, checkDesignName, nameConflict } from './link-designer-design-naming.js';
import { ROTATING_LINES } from './link-designer-design.js';
import { PROPOSAL_NAMES } from './link-designer-proposals.js';
import { docPayload, liveEntryFrom, binEntryFromDoc, binEntryFrom } from './link-designer-design-doc.js';
import { isOlderDesign, olderDesigns, canKeepOnlyShortlist, keepOnlyShortlistMessage, keptOnlyShortlistLine, OLDER_BEFORE } from './link-designer-shortlist.js';
import { formatDayMonthYear } from './date-format.js';
import { parseDesignImport, summariseImport } from './link-designer-import.js';
import { deletedLabel } from './link-designer-deletion.js';
import { writeFailureLine } from './claim-retry.js';
import { LOAD_FAILED_NO_MAKE, QUEUED_SAVE } from './link-designer-action-words.js';

/**
 * @typedef {object} LibraryContext
 * @property {ReturnType<typeof import('./link-designer-design-store.js').createDesignStore>} store  the design store (link-designer-design-store.js)
 * @property {string} currentUser            who is signed in (a name) — stamps a write, attributes a delete
 * @property {() => any[]} getDesigns        the live designs, for the duplicate-name rule
 * @property {(d: any) => void} addDesign    add a created or restored design to the list, in order
 * @property {(d: any) => void} activate     open a design in the editor
 * @property {() => boolean} isDirty         would leaving the open design lose unsaved work?
 * @property {() => boolean} hasOpenDesign   is any design open? (a restore into an empty workspace opens it)
 * @property {() => void} renderPicker       repaint the design picker
 * @property {() => Promise<void>} refreshLists  re-read both lists from the server
 * @property {(msg: string, kind?: 'ok'|'err'|'') => void} actionStatus  the workspace's status line;
 *   `''` is its neutral voice, neither a success nor a failure (a write queued in this browser)
 * @property {() => any} getHeader           the masthead, once built (the bin opens from its ··· sheet)
 * @property {(ids: Set<string>, mark: any) => boolean} removeDesigns  drop these from the live list; if one was open,
 *   open the next live design, else the first of the shortlist (Keep only the shortlist) — unless it was
 *   EDITED since `mark` (`snapshot`'s, as the moves began): then its edits stay, as an unsaved new design,
 *   and it returns true
 * @property {() => any} [snapshot]  where the page stands — which design is open, and what it holds
 * @property {(id: string, settled?: Promise<string>) => void} markQueued  this design's last write is only in THIS BROWSER's queue
 *   (a create the store returned `queued`) — the coordinator's record, which the masthead's pill reads;
 *   `settled` says how that write ended (link-designer-design-store.js rule 6)
 * @property {() => boolean} [loadFailed]  the designs' last read FAILED: an import is refused until Try again answers
 * @property {() => boolean} [isLoading]  the designs' first read has not answered yet: an import is refused, as
 *   `createDesign` refuses, never resting on the shut ··· button alone
 * @property {() => (string|null)} [activeId]  the open SAVED design's id — null for a proposal's copy
 *   or an unsaved design. Without it, Keep only the shortlist cannot tell whether the open design is
 *   among those moving, and warns about unsaved work whenever there is any
 */

/** What Keep only the shortlist says when the open design moved while it was being edited. */
const EDITS_KEPT = 'What you changed in the open design while they moved is still here, not saved — Save keeps it as a new design.';

/** What a write still in this browser's queue is called — `saveChanges`'s own words (`QUEUED_SAVE`), one sentence in
 *  one place. */
const IN_THIS_BROWSER = `${QUEUED_SAVE}.`;

/**
 * Build the library and wire its two panels. Call once, after the design store exists.
 * @param {LibraryContext} ctx
 */
export function createDesignLibrary(ctx) {
    /**
     * Deleted designs, newest first — the "Recently deleted" bin. Held in memory with their patterns so a restore is a
     * field-clearing merge, never a re-upload of a stale copy.
     *  @type {Array<{id:string, name:string, patterns:Object, window?:*, deletedAt:*, deletedBy:string}>}
     */
    let bin = [];
    /** Automatic moves to the bin still in flight. @type {Map<string, Promise<any>>} */
    const _pending = new Map();
    /**
     * Bin rows with a Restore or Remove for good still answering. The buttons stay live during the await, and a second
     * tap ran the action again (a second restore reported, as an error, that "someone else" had restored it). A row
     * takes one action at a time. @type {Set<string>}
     */
    const _busy = new Set();

    // ── Import a pasted design ──────────────────────────────────────────────────────────────────
    //
    // The RULES are in `link-designer-import.js`; this is the panel. Two deliberate things about the flow:
    //
    //  1. PREVIEW BEFORE SAVE, always, even when the paste is perfect: the design is unseen as a grid and came from
    //     somebody else, so "it parsed" is not "this is what I meant". Preview import states what would be written and
    //     any assumption made; only then does Create new design appear.
    //  2. It saves as a NEW design and never touches the open one — an import that could overwrite the design in front
    //     of you is one mis-tap from destroying work.

    /** The parse result the check produced, or null. Cleared whenever the text changes. */
    /** @type {any} */
    let _importParsed = null;
    /** The import lightbox handle, assigned by `initDesignImport` below. @type {any} */
    let _importLb = null;
    /** Is the import panel in front of the designer? Kept by its own open and close. */
    let _importShowing = false;

    /** @param {string} id */
    function _importEl(id) { return /** @type {any} */ (document.getElementById(id)); }

    /** Write the status line in one of its three voices. */
    /** @param {string} msg @param {string|null} tone */
    function _importStatus(msg, tone) {
        const el = _importEl('linksImportStatus');
        if (!el) return;
        el.textContent = msg;
        el.className = 'li-status' + (tone ? ` li-status--${tone}` : '');
    }

    /** Back to "nothing checked yet" — called on open and on every edit of the PASTE. */
    function _importReset() {
        _importParsed = null;
        const save = _importEl('linksImportSave');
        const check = _importEl('linksImportCheck');
        if (save) save.hidden = true;
        if (check) check.hidden = false;
        _importStatus('', null);
    }

    async function openImport() {
        // Not while the designs' last read FAILED: an import opens a design, which takes the grid card's Try again away,
        // and its name would be checked against a list that is not there (LOAD_FAILED_NO_MAKE).
        if (ctx.loadFailed?.()) { ctx.actionStatus(LOAD_FAILED_NO_MAKE); return; }
        // …nor while it is still LOADING: the design made would be checked against a list that has not arrived, and the
        // load replaces the working copy when it lands.
        if (ctx.isLoading?.()) return;
        // An import ends in `_activateDesign`, so it replaces the working copy like the other paths
        // that ask first — and asks here, before any typing, as `createDesign` does: the page's ONE discard question,
        // titled, with the action's own word on the button.
        if (ctx.isDirty() && !await confirmDialog({ ...DISCARD_QUESTION, confirmLabel: 'Import' })) return;
        const text = _importEl('linksImportText');
        const name = _importEl('linksImportName');
        if (!text) return;
        text.value = '';
        if (name) name.value = '';
        _importReset();
        _importLb?.open();
    }

    /** Parse what is in the box and report it. Never writes anything. */
    function checkImport() {
        const text = _importEl('linksImportText');
        const r = parseDesignImport(text?.value ?? '', { lines: ROTATING_LINES });
        if (!r.ok) {
            _importParsed = null;
            // Belt and braces: any edit to the paste already ran `_importReset`, so the button is normally hidden. Kept
            // so the refusal branch does not depend on a distant listener — and a mutation removing it survives the e2e
            // for exactly that reason.
            const save = _importEl('linksImportSave');
            if (save) save.hidden = true;
            _importStatus(r.error, 'bad');
            return;
        }
        _importParsed = r;
        // A pasted name only fills the field when the reader has not typed one — their own name for
        // a colleague's proposal is the more considered of the two.
        const nameEl = _importEl('linksImportName');
        if (nameEl && !nameEl.value.trim() && r.name) nameEl.value = r.name;

        const s = summariseImport(r.patterns, ROTATING_LINES);
        const lines = [`${s.filled} of ${s.lines} lines · ${s.worked} duties · ${s.spare} spare days · ${s.rest} rest days.`];
        // Warnings BEFORE the save, never after it — a decision reported once the write has
        // happened is a notification rather than a choice.
        for (const w of r.warnings) lines.push(`• ${w}`);
        _importStatus(lines.join('\n'), r.warnings.length ? 'warn' : 'ok');

        const save = _importEl('linksImportSave');
        const check = _importEl('linksImportCheck');
        if (save) save.hidden = false;
        if (check) check.hidden = true;
    }

    /** Write the checked design as a new one. */
    async function saveImport() {
        if (!_importParsed) return;
        const name = (_importEl('linksImportName')?.value ?? '').trim();
        if (!name) { _importStatus('Give the design a name first.', 'bad'); return; }
        const nameCheck = checkDesignName(name, { designs: ctx.getDesigns(), proposalNames: PROPOSAL_NAMES });   // a proposal's name too
        if (!nameCheck.ok) { _importStatus(nameCheck.message || 'That name cannot be used.', 'bad'); return; }
        const btn = _importEl('linksImportSave');
        if (btn) btn.disabled = true;
        _importStatus('Saving…', null);
        try {
            const patterns = _importParsed.patterns;
            // An imported design starts on the app default window, like a new one — a window the paste never mentioned
            // must not be inferred from its duties. Through the store, so the baseline is armed identically however a
            // design is born.
            const { id: importedId, updatedAt: ts, baseline: impBase, queued, settled } = await ctx.store.create(
                docPayload({ name, patterns, window: null },
                           { updatedBy: ctx.currentUser, updatedAt: serverTimestamp() }));
            const d = liveEntryFrom({ id: importedId, name, patterns, window: null }, { updatedAt: ts, updatedBy: ctx.currentUser, revision: impBase.loadedRevision });
            ctx.addDesign(d);
            // Recorded BEFORE the open or repaint below, which draws the masthead's pill: unrecorded, a queued import's
            // pill said "Saved" under a line saying "in this browser".
            if (queued) ctx.markQueued(importedId, settled);
            // OPENED ONLY FROM THE PANEL IT WAS SAVED FROM: on a weak connection the designer can close the panel and
            // return to their design while the create waits, and opening the import when it landed replaced what they
            // had edited since. Closed, it is listed and left for them.
            const stillShowing = _importShowing;
            if (stillShowing) { _importLb?.close(); ctx.activate(d); } else ctx.renderPicker();
            // A create that had to be QUEUED is in this browser, not on the server, and says so in `saveChanges`'s
            // words without the success colour (link-designer.md → "A queued save does not say"); a confirmed
            // one is a success, not an error.
            ctx.actionStatus([`Imported “${name}”.`,
                queued ? IN_THIS_BROWSER : '',
                stillShowing ? '' : 'It is in the design list, not opened, because the import panel was closed while it saved.',
                'Check it against the sheet it came from.'].filter(Boolean).join(' '), queued ? '' : 'ok');
        } catch (err) {
            console.error('[Link Designer] Import failed:', err);
            _importStatus(writeFailureLine(err, { failed: 'Couldn’t save the design', what: 'this design', whereToCheck: 'the design list' }), 'bad');
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    // ============================================
    // RECENTLY DELETED (soft delete)
    // ============================================

    /** Bin-panel feedback line. @param {string} msg @param {'ok'|'err'} [kind] */
    function _binStatus(msg, kind = 'err') {
        const el = document.getElementById('designBinStatus');
        if (el) { el.textContent = msg; el.className = 'bin-status ' + kind; }
    }

    /**
     * Restore a deleted design: clears the two fields with `deleteField()` on a MERGE write, never a whole-document
     * re-write — the patterns here were read at page load, and a full replace would push that copy over what the design
     * held when deleted.
     * @param {any} id
     */
    async function restoreDesign(id) {
        const d = bin.find(x => x.id === id);
        if (!d || _busy.has(id)) return;
        // The duplicate-name rule every other way in already holds — the bin was the way round it.
        // Never against its OWN row: a save only this browser holds keeps a binned design listed (`mergeListAnswer`).
        if (checkName(d.name, { existing: ctx.getDesigns().filter(x => x.id !== id), noun: 'design' }).reason === 'duplicate') {
            _binStatus(`There is already a design called “${d.name}”. Rename that one first, then restore this — two with the same name cannot be told apart in the list.`);
            return;
        }
        _busy.add(id);
        try {
            await _pending.get(id);
            const res = await ctx.store.restore(id, ctx.currentUser);
            // TWO OUTCOMES A COLLEAGUE ALREADY SETTLED — neither changed by retrying, so never "check your
            // connection", which blames the network for a deliberate act. One handler: only the sentence differs. The store
            // reports the state; the wording is the workspace's.
            const settledElsewhere = /** @type {Record<string, string>} */ ({
                gone: `“${d.name}” was already removed for good by someone else, so there was nothing to restore.`,
                'already-restored': `“${d.name}” had already been restored by someone else — it is back in the list.`,
            })[res.status];
            if (settledElsewhere) {
                await ctx.refreshLists();
                _binStatus(settledElsewhere);
                return;
            }
            const { updatedAt: restoredTs, revision: restoredRev, data } = res;
            bin = bin.filter(x => x.id !== id);
            // The store armed the baseline from the server. A restored design is an OLD document a co-editor may still
            // hold, so no baseline would let the next save skip "someone else saved" entirely; a null stamp reads as
            // UNKNOWN (guard on), never "nothing to compare".
            //
            // Built from what the SERVER holds (`data`, read inside the restore's transaction), not the bin row `d`,
            // only as fresh as the bin's opening: pairing that stale copy with the server's new revision overwrote a
            // colleague's newer save without a prompt. The store always returns `data` with `ok`; the fallback is for a
            // malformed reply.
            const restored = liveEntryFrom(data ? binEntryFromDoc(id, data) : d,
                { updatedAt: restoredTs, updatedBy: ctx.currentUser, revision: restoredRev });
            ctx.addDesign(restored);
            // Restoring into an EMPTY workspace OPENS the design — the masthead names the open one.
            if (!ctx.hasOpenDesign()) ctx.activate(restored); else ctx.renderPicker();
            renderBinList();
            // A SHORTLISTED PROPOSAL OF THE SAME NAME cannot be refused like other clashes: a proposal cannot be
            // renamed, so refusing would leave this design in the bin for good. It comes back, and the line says what
            // to do.
            _binStatus(nameConflict(restored.name, [...PROPOSAL_NAMES])
                ? `“${restored.name}” restored. A shortlisted proposal has the same name — rename this one, so the two can be told apart in the list.`
                : `“${restored.name}” restored.`, 'ok');
        } catch (err) {
            console.error('[Link Designer] Restore failed:', err);
            _binStatus(writeFailureLine(err, { failed: 'Couldn’t restore that design', what: 'this change', whereToCheck: 'the design list' }));
        } finally {
            _busy.delete(id);
        }
    }

    /**
     * Remove a deleted design for good (the only hard delete left in the workspace).
     * @param {any} id
     */
    async function purgeDesign(id) {
        const d = bin.find(x => x.id === id);
        if (!d || _busy.has(id)) return;
        _busy.add(id);   // from the question on, so a double tap cannot stack two confirms either
        try {
            if (!await confirmDialog({
                title: 'Remove for good',
                message: `Permanently remove “${d.name}”?\n\nThis cannot be undone.`,
                confirmLabel: 'Remove for good',
                danger: true,
            })) return;
            await purgeConfirmed(id, d);
        } finally {
            _busy.delete(id);
        }
    }

    /** The removal itself, once confirmed. @param {string} id @param {any} d the bin row */
    async function purgeConfirmed(id, d) {
        try {
            // The store re-reads inside the transaction. It matters most here, the only hard delete: the pressed row
            // may be stale (A opens the bin, B restores, A presses Remove for good).
            await _pending.get(id);
            const outcome = await ctx.store.purge(id);
            if (outcome === 'restored-elsewhere') {
                // Say what happened rather than "couldn't remove": someone put it back on purpose,
                // and the right next step is to look at it again, not to retry.
                await ctx.refreshLists();
                _binStatus(`“${d.name}” was restored by someone else, so it was not removed.`);
                return;
            }
            bin = bin.filter(x => x.id !== id);
            ctx.renderPicker();
            renderBinList();
            _binStatus(`“${d.name}” removed.`, 'ok');
        } catch (err) {
            console.error('[Link Designer] Permanent delete failed:', err);
            _binStatus(writeFailureLine(err, { failed: 'Couldn’t remove that design', what: 'this change', whereToCheck: 'the design list' }));
        }
    }

    /**
     * Rebuild the Recently-deleted list, keeping the keyboard's place in it: on the same button of the same row, else —
     * that row just restored or removed — of the row now in its place, else on the panel's ✕.
     */
    function renderBinList() {
        const list = document.getElementById('designBinList');
        if (!list) return;
        const held = /** @type {HTMLElement|null|undefined} */ (document.activeElement?.closest('#designBinList .dialog-btn'));
        const at = held ? [...list.querySelectorAll('.bin-row')].findIndex(r => r.contains(held)) : -1;
        drawBinRows(list);
        if (!held) return;
        const kind = held.classList.contains('bin-purge') ? '.bin-purge' : '.bin-restore';
        const buttons = /** @type {HTMLElement[]} */ ([...list.querySelectorAll(kind)]);
        (buttons.find(b => b.dataset.id === held.dataset.id) ?? buttons[at] ?? document.getElementById('designBinClose'))?.focus();
    }

    /** The bin's rows, or the line that says it is empty. @param {HTMLElement} list */
    function drawBinRows(list) {
        if (bin.length === 0) {
            list.innerHTML = '<p class="bin-empty">Nothing here. Deleted designs appear in this list.</p>';
            return;
        }
        const now = Date.now();
        list.innerHTML = bin.map(d => {
            const id = escapeHtml(d.id);
            return `<div class="bin-row">` +
                `<div class="bin-row-main">` +
                    `<span class="bin-row-name">${escapeHtml(d.name)}</span>` +
                    `<span class="bin-row-meta">${escapeHtml(deletedLabel(d, now))}</span>` +
                `</div>` +
                // The app's canonical dialog button pair — same recipe, 44px touch target and press feedback as every
                // confirm dialog, never a page-local recipe.
                `<div class="bin-row-actions">` +
                    `<button class="bin-restore dialog-btn dialog-btn-confirm" data-id="${id}" type="button" ` +
                        `aria-label="Restore ${escapeHtml(d.name)}">Restore</button>` +
                    `<button class="bin-purge dialog-btn dialog-btn-cancel btn-destroys" data-id="${id}" type="button" ` +
                        `aria-label="Remove for good — ${escapeHtml(d.name)}">Remove for good</button>` +
                `</div></div>`;
        }).join('');
    }

    /** Wire the bin button + panel — called once on page load. */
    function initDesignBin() {
        const overlay = document.getElementById('designBinLightbox');
        const content = document.getElementById('designBinContent');
        const closeBtn = document.getElementById('designBinClose');
        if (!overlay || !content || !closeBtn) return;
        const lb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (content),
            closeBtn: /** @type {HTMLElement} */ (closeBtn),
            onOpen() { _binStatus('', 'ok'); renderBinList(); },
        });
        document.getElementById('designBinBtn')?.addEventListener('click', () => { const h = ctx.getHeader(); if (h) h.viaSheet(() => lb.open()); else lb.open(); });   // via the ··· sheet
        document.getElementById('designBinList')?.addEventListener('click', e => {
            const t = /** @type {Element} */ (e.target);
            const restore = /** @type {HTMLElement|null} */ (t.closest('.bin-restore'));
            const purge   = /** @type {HTMLElement|null} */ (t.closest('.bin-purge'));
            if (restore)    restoreDesign(restore.dataset.id);
            else if (purge) purgeDesign(purge.dataset.id);
        });
    }

    /** Wire the import panel — called once on page load, like the bin. */
    function initDesignImport() {
        const overlay = document.getElementById('linksImportLb');
        const content = document.getElementById('linksImportContent');
        const closeBtn = document.getElementById('linksImportClose');
        if (!overlay || !content || !closeBtn) return;
        _importLb = createLightbox({
            overlay,
            content:  /** @type {HTMLElement} */ (content),
            closeBtn: /** @type {HTMLElement} */ (closeBtn),
            initialFocus: () => document.getElementById('linksImportText'),
            onOpen()  { _importShowing = true; },
            onClose() { _importShowing = false; },
        });
        document.getElementById('linksImportCheck')?.addEventListener('click', checkImport);
        document.getElementById('linksImportSave')?.addEventListener('click', saveImport);
        document.getElementById('linksImportCancel')?.addEventListener('click', () => _importLb?.close());
        // EDITING THE PASTE invalidates the check, or Save stays armed against the PREVIOUS parse — shown one design,
        // saving another, the one outcome this two-step exists to stop.
        //
        // THE NAME DOES NOT: `_importParsed` depends on the TEXT alone, and `saveImport` reads and validates the name
        // fresh. Resetting on it fired on the commonest path — `checkImport` pre-fills the name, so a reader renaming a
        // colleague's proposal watched Save disappear.
        document.getElementById('linksImportText')?.addEventListener('input', _importReset);
    }

    // ── Keep only the shortlist ─────────────────────────────────────────────────────────
    //
    // The admin's, while anything older is left. The RULES are link-designer-shortlist.js (what counts as older, and
    // why this is a press, not a move on page open). Here is the press: a dialog naming every design that will move and
    // who last saved it, BEFORE anything is written; then one `binIfStill` per design, which asks the rule again inside
    // its transaction (a design a colleague saved since the dialog opened is spared); then the list moving in memory
    // exactly as those transactions moved it, as a delete does.

    const isAdmin = rolesFor(ctx.currentUser).admin;   // auth-policy.js's one reading of the role, as the coordinator's
    let keeping = false;   // a press in flight: a second would list designs already on their way
    const keepOffered = () => !keeping && canKeepOnlyShortlist({ isAdmin, designs: ctx.getDesigns() });

    async function keepOnlyShortlist() {
        if (!keepOffered()) return;
        const older = olderDesigns(ctx.getDesigns());
        // Unsaved work is lost only if the OPEN design is one of those moving (`removeDesigns` replaces the working
        // copy only then), so the dialog says so only then. Without `activeId` it cannot tell, and warns: the safe
        // direction.
        const openMoves = !ctx.activeId || older.some(d => d.id === ctx.activeId?.());
        if (!await confirmDialog({
            title: 'Keep only the shortlist',
            message: keepOnlyShortlistMessage(older, { currentUser: ctx.currentUser, dirty: ctx.isDirty() && openMoves }),
            confirmLabel: 'Move them',
            danger: true,
        })) return;
        keeping = true;
        // Where the page stood as the moves began: a design edited while they run keeps its edits.
        const mark = ctx.snapshot?.() ?? null;
        try {
            const results = await Promise.allSettled(older.map(d => ctx.store.binIfStill(d.id, ctx.currentUser, isOlderDesign)));
            const moved = new Set(older.filter((_, i) => results[i].status === 'fulfilled' && /** @type {any} */ (results[i]).value === 'moved').map(d => d.id));
            const failed = results.filter(r => r.status === 'rejected');
            for (const r of failed) console.error('[Link Designer] Keep only the shortlist: a move failed:', /** @type {PromiseRejectedResult} */ (r).reason);
            for (const d of older) if (moved.has(d.id)) bin.unshift(binEntryFrom(d, ctx.currentUser));
            const kept = moved.size ? ctx.removeDesigns(moved, mark) : false;
            // A design the transaction SKIPPED was saved, binned or removed by somebody else meanwhile;
            // the server knows which, so ask it rather than guess.
            if (moved.size + failed.length < older.length) await ctx.refreshLists();
            ctx.actionStatus(keptOnlyShortlistLine(moved.size, failed.length) + (kept ? ` ${EDITS_KEPT}` : ''),
                failed.length ? 'err' : kept ? '' : 'ok');
        } finally {
            keeping = false;
        }
    }

    // The row lives in the ··· More sheet and is wired HERE, like the bin's: shown when the sheet opens and something
    // older is left, run through the masthead's `viaSheet` so the sheet has faded before the dialog arrives.
    const keepRow = document.getElementById('keepShortlistBtn');
    // The date the row names is OLDER_BEFORE's, read from its UTC parts so no time zone moves the day —
    // never typed into the markup beside it.
    const _olderBefore = new Date(OLDER_BEFORE);
    const _beforeWords = formatDayMonthYear(new Date(_olderBefore.getUTCFullYear(), _olderBefore.getUTCMonth(), _olderBefore.getUTCDate()));
    document.getElementById('designMoreBtn')?.addEventListener('click', () => {
        if (!keepRow) return;
        keepRow.hidden = !keepOffered();
        const when = document.getElementById('keepShortlistBefore');
        if (when) when.textContent = _beforeWords;
    });
    keepRow?.addEventListener('click', () => { const h = ctx.getHeader(); if (h) h.viaSheet(keepOnlyShortlist); else keepOnlyShortlist(); });

    initDesignBin();
    initDesignImport();

    return {
        openImport,
        renderBinList,
        keepOnlyShortlist,
        /** @returns {any[]} the bin, newest first */
        binList: () => bin,
        /** Replace the bin wholesale — a fresh read of the collection. @param {any[]} list */
        setBin: (list) => { bin = list; },
        /** A design the workspace just deleted, at the top. @param {import('./link-designer-design-doc.js').BinEntry} entry */
        addToBin: (entry) => { bin.unshift(entry); },
        /** Put this entry at the top, replacing any older copy of it. @param {import('./link-designer-design-doc.js').BinEntry} entry */
        upsertBin: (entry) => { bin = [entry, ...bin.filter(x => x.id !== entry.id)]; },
        /**
         * Register an automatic move still in flight; a restore or purge of it waits. The stored promise NEVER rejects
         * (a failed move must not read as a failed restore), and only THIS move may clear its entry, so an older one
         * settling late cannot stop a restore waiting for a newer one.
         *  @param {string} id @param {Promise<any>} p
         */
        trackBinMove: (id, p) => {
            const stored = p.catch(() => {}).finally(() => { if (_pending.get(id) === stored) _pending.delete(id); });
            _pending.set(id, stored);
        },
    };
}

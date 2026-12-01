// @ts-check
/**
 * link-designer-working-state.js — the Link Designer's working state, with one owner: the open working copy, whether
 * it is unsaved (`dirty`), which saved design or proposal it is, the baseline its next save is checked against, and
 * `activation` (out of link-designer-app.js on 1 Dec 2026).
 *
 * Owns: those five things, and every TRANSITION of them, each written once as a named operation — open a design (the
 *   ONE way the copy is replaced), follow a newer save of a clean design, an edit, a refused save made unsaved again,
 *   a kept draft restored, a first save named, a save landed or failed, a first save's id adopted, a rename. The
 *   fields are getters with no setters, so a path that assigns one throws instead of quietly forking the state.
 * Does NOT own: the design LIST, the bin, the queued saves or `savingKeys` (link-designer-app.js and the modules it
 *   wires), what any transition SAYS or repaints (the coordinator), the store's protocol (link-designer-design-store.js),
 *   or how a baseline is derived from an entry or a draft (`baselineFromEntry`, link-designer-concurrency.js;
 *   `draftBaseline`, unsaved-draft.js). No DOM, no Firebase, no storage: `remember` is handed in.
 *
 * ── THE BASELINE ────────────────────────────────────────────────────────────────────────────────
 *
 * `loadedRevision` moves only to a revision this page committed or read; `loadedUpdatedAt` (millis) is the fallback;
 * `baselineUnknown` says a read-back failed, so the next save asks rather than reading "no document" as safe
 * (invariant 5). It moves as a TRIPLE wherever it is taken whole — from an entry, a landed save, a refused save's
 * earlier baseline, a kept draft — never `baselineUnknown = false` beside a possibly-null stamp (the v17.18 bug).
 *
 * ── ORDERINGS THE CALLERS DEPEND ON, kept exactly as they were in the coordinator ──────────────────
 *
 *   1. `activation` moves on every `open`, so a write in flight captures it BEFORE its first await and asks
 *      `isCurrent` when it lands: the page no longer shows what it wrote. `saveLanded`, `adoptCreated` and
 *      `saveFailed` ask it themselves, so none of them can touch a design the page has moved on from.
 *   2. A save's baseline is READ AT EACH CALL to the store (`baseline()`), not once at the press: the first after
 *      the session is ready, each forced re-save after its question has been answered. A landed save then REPLACES
 *      the triple — only while still current — and only after the caller has recorded the entry and the queue.
 *   3. `dirty` after a landed save is whether the copy on screen still equals what was WRITTEN (the payload, built
 *      inside the store's transaction), so edits made while the save was in flight stay unsaved.
 *   4. A rename reads its baseline BEFORE the store's transaction and advances it AFTER, by ID rather than by
 *      activation: the design open when the answer lands is the one whose baseline moves, and only when the store
 *      found nobody else saved since (`baselineFresh`). The name goes on the copy before that question is asked.
 *   5. `follow` does NOT move `activation`: it is the same design, clean, taking its entry's newer version — the
 *      coordinator calls it only with nothing unsaved and no save of it in flight.
 *   6. A restored draft lands on the copy `open` has just made, so its id is the entry's; the draft's baseline is
 *      taken only for a SAVED design — a proposal keeps the one its entry gave, as a new design would.
 *
 * Tested by link-designer-working-state.test.mjs; end to end in e2e/link-designer.spec.js and e2e/signed-in.spec.js.
 */

import { isProposalId } from './link-designer-proposals.js';
import { workingCopy } from './link-designer-design-doc.js';
import { baselineFromEntry } from './link-designer-concurrency.js';
import { normaliseWindow } from './link-designer-window.js';

/**
 * @typedef {{ loadedRevision: number|null, loadedUpdatedAt: number|null, baselineUnknown: boolean }} Baseline
 * @typedef {{ id: string|null, name: string, patterns: Object, window?: any }} WorkingCopy
 * @typedef {{ toMillis?: () => number }} Stamp  a Firestore Timestamp, as far as the baseline reads one
 * @typedef {{ id: string, name?: string, patterns?: Record<string, any>, window?: unknown, updatedAt?: Stamp|null,
 *             revision?: number|null, savedAt?: unknown }} Entry  a saved design's list entry, or a proposal's
 */

/**
 * The working state of one page life (one init() pass).
 * @param {{ remember?: (id: string) => void }} [o]  `remember`: which design to open on the next visit
 */
export function createWorkingState({ remember = () => {} } = {}) {
    /** The working copy; `id` null while unsaved. @type {WorkingCopy|null} */
    let design = null;
    let dirty = false;
    /** @type {string|null} */ let designId = null;   // null while unsaved
    /** The proposal whose unsaved copy is open, or null — opened with NO designId, so no write can address it. */
    /** @type {string|null} */ let proposalId = null;
    /** Moves whenever the working copy is replaced, so a write that lands later knows the page has moved on. */
    let activation = 0;
    /** @type {number|null} */ let loadedRevision = null;
    /** @type {number|null} */ let loadedUpdatedAt = null;
    let baselineUnknown = false;

    /** @param {Baseline} b */
    const takeBaseline = (b) => { ({ loadedRevision, loadedUpdatedAt, baselineUnknown } = b); };

    return {
        get design() { return design; },
        get dirty() { return dirty; },
        get designId() { return designId; },
        get proposalId() { return proposalId; },
        /** The saved design's id, else the open proposal's: what compare, the targets and a kept draft are keyed by. */
        get openId() { return designId ?? proposalId; },
        get activation() { return activation; },
        /** The baseline as it stands now, as a fresh triple. @returns {Baseline} */
        baseline: () => ({ loadedRevision, loadedUpdatedAt, baselineUnknown }),
        /** True while the page shows the copy it showed at `act` (ordering 1). @param {number} act */
        isCurrent: (act) => act === activation,
        /** The open design's CONTENT, so a write that lands late can tell whether anything was edited meanwhile
         *  (links-app-3). Not the name: a rename is saved as it is made. */
        contentKey: () => JSON.stringify(design ? [design.patterns, normaliseWindow(design.window)] : null),

        /**
         * The ONE way the working copy is replaced. `entry` — a saved design or a proposal — opens CLEAN on the baseline
         * `baselineFromEntry` derives; a proposal opens with no saved id, so every write path treats it as new
         * (link-designer-proposals.js). With no entry, `copy` is a NEW unsaved design — no id, no name until its first
         * save — on the baseline already held. `activation` moves (ordering 1). The caller renders.
         * @param {Entry|null} entry @param {{ copy?: WorkingCopy|null, remember?: boolean }} [o]  `remember`: open it again on the next visit
         */
        open(entry, { copy = null, remember: keep = true } = {}) {
            activation++;
            proposalId = entry && isProposalId(entry.id) ? entry.id : null;
            designId = entry && !proposalId ? entry.id : null;
            if (keep) remember(entry?.id ?? '');
            design = entry ? workingCopy(entry) : copy;
            if (entry) takeBaseline(baselineFromEntry(entry));
            dirty = !entry && !!copy;
        },

        /** The open design becomes its entry's version, baseline included — nothing on it is unsaved (ordering 5).
         *  @param {Entry} entry */
        follow(entry) {
            design = workingCopy(entry);
            takeBaseline(baselineFromEntry(entry));
        },

        /** An edit of the grid: the copy is unsaved. */
        markDirty() { dirty = true; },

        /** The designer changed the working copy — its window, or a build's patterns: the copy `change` returns replaces
         *  it, unsaved. False, and nothing changes, while no design is open.
         *  @param {(d: WorkingCopy) => WorkingCopy} change */
        edit(change) {
            if (!design) return false;
            design = change(design);
            dirty = true;
            return true;
        },

        /** The server REFUSED a save of the open design (store rule 6): it is unsaved again, on the baseline from before
         *  that save. @param {Baseline} before */
        unsavedOn(before) {
            takeBaseline(before);
            dirty = true;
        },

        /** A kept draft back on the copy `open` has just made (ordering 6), UNSAVED.
         *  @param {Object} patterns @param {unknown} window @param {Baseline} kept  the baseline it was edited against */
        restoreDraft(patterns, window, kept) {
            design = { id: design?.id ?? null, name: design?.name ?? '', patterns, window };
            if (designId) takeBaseline(kept);
            dirty = true;
        },

        /** An unsaved design gets its name at its FIRST save (header rule 3). Returns the name it had before — a
         *  proposal's own, or none — so a first save that fails can put it back. @param {string} name */
        nameFirstSave(name) {
            const d = /** @type {WorkingCopy} */ (design);   // the caller's press found a design open
            const before = d.name ?? '';
            d.name = name;
            return before;
        },

        /** A first save MADE the design: the copy takes its id, while the page still shows it. Returns whether it did.
         *  @param {number} act @param {string} id */
        adoptCreated(act, id) {
            if (act !== activation || !design) return false;
            designId = id; proposalId = null;
            design.id = id;
            remember(id);
            return true;
        },

        /**
         * A save landed (ordering 2, 3): the baseline is the one it committed, and `dirty` clears only if nothing was
         * edited since the payload was built. Null, and nothing changes, when the page has moved on; else whether the
         * copy on screen is what was written.
         * @param {number} act @param {Baseline} base @param {{ patterns: any, window: any }} written
         * @returns {boolean|null}
         */
        saveLanded(act, base, written) {
            if (act !== activation) return null;
            takeBaseline(base);
            const same = JSON.stringify([design?.patterns, normaliseWindow(design?.window)])
                === JSON.stringify([written.patterns, written.window]);
            dirty = !same;
            return same;
        },

        /**
         * A save FAILED: the copy stays unsaved. A FIRST save that failed made nothing, so it named nothing (header
         * rule 3): the name this press put on the copy comes off again — only on that same copy, still unsaved. Null
         * when the page has moved on; else whether the name was put back.
         * @param {number} act @param {WorkingCopy} saved  the copy the save was for @param {string|undefined} nameBefore
         * @returns {boolean|null}
         */
        saveFailed(act, saved, nameBefore) {
            if (act !== activation) return null;
            dirty = true;
            if (nameBefore !== undefined && !designId && design === saved) { saved.name = nameBefore; return true; }   // `saved` IS the open copy
            return false;
        },

        /** The baseline a rename is checked against (ordering 4): the open design's own, else its entry's.
         *  @param {unknown} id @param {{ updatedAt?: Stamp|null, revision?: number|null }} entry */
        renameBaseline(id, entry) {
            const open = id === designId;
            return {
                preBaseline: open ? loadedUpdatedAt : (entry.updatedAt?.toMillis?.() ?? null),
                preRevision: open ? loadedRevision : (entry.revision ?? null),
            };
        },

        /** A rename was written: the open copy carries the new name. @param {unknown} id @param {string} name */
        renamed(id, name) {
            if (id === designId && design) design.name = name;
        },

        /** A rename moved the revision with nobody else's save since (`baselineFresh`): the open design's baseline
         *  follows, to the revision it COMMITTED (ordering 4). Returns whether the design is open.
         *  @param {unknown} id @param {{ updatedAt?: Stamp|null }} live  its entry, already updated @param {unknown} revision */
        renameAdvanced(id, live, revision) {
            if (id !== designId) return false;
            loadedUpdatedAt = live.updatedAt?.toMillis?.() ?? loadedUpdatedAt;
            if (typeof revision === 'number') loadedRevision = revision;
            return true;
        },
    };
}

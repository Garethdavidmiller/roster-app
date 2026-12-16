// @ts-check
/**
 * link-designer-action-words.js — what the Link Designer's design actions SAY: the save row's queued and refused lines,
 * the questions the save conversation asks, and the status lines a create, a copy, a delete and the old-length bin
 * leave behind. Pure: no DOM, no Firebase.
 *
 * Owns the words and the choices between them — whose version "someone else saved" names, whether a queued design says
 * it uploads later, which of three sentences says why a proposal is open after a delete, how many designs an old-length
 * move names — each tested in link-designer-action-words.test.mjs. The coordinator's dialogs are here too, but for
 * the leave and discard questions every page shares (page-session.js, which this pure module must not import).
 * Does NOT own WHEN anything is said or asked, or what is done with the answer (link-designer-app.js), the store's
 * outcomes (link-designer-design-store.js) or a delete's own outcome line (link-designer-deletion.js →
 * `deleteOutcomeLine`).
 * link-designer.md binds these sentences: a queued save never says "✓ Saved", and "Save a copy as…" is worded
 * differently on purpose (Every way of losing unsaved work asks first).
 */

import { formatClock } from './date-format.js';
import { PREVIOUS_LINK_LENGTH } from './link-designer-design-doc.js';

/** What a write QUEUED in this browser says: never "✓ Saved", and never "when you're back online", which promised an
 *  upload a closed page cannot make (iPhone audit, Nov 2026). */
export const QUEUED_SAVE = 'Saved in this browser — it uploads the next time the Link Designer is open here with a connection';
/** What an open design says when the server REFUSED the save queued in this browser (store rule 6). */
export const REFUSED_SAVE = 'Not saved — the server refused the save made in this browser. Your changes are still here; if saving fails again, contact the admin.';

/** New blank design, Import or Build the link while the last read of the designs FAILED: the list is not in, so a
 *  design made now could repeat a saved one and its name is checked against nothing (`emptyStateFor`). The way on is the
 *  grid card's Try again, which stays on screen because nothing opens until the list is in. */
export const LOAD_FAILED_NO_MAKE = 'Your saved designs didn’t load. Press Try again in the Link design card first, so no design is made twice.';

/** A second New blank design or Save a copy as… while one is still being made (links-app-3). @param {string} name */
export const stillMakingLine = (name) => `“${name}” is still being created — try again once it is in the list.`;

/**
 * A design New blank design or Save a copy as… made has landed, but was NOT opened because the page moved on.
 * @param {{ made: string, queued: boolean, switched: boolean }} o  `made` names it in a sentence ("“Option A”",
 *   "The copy “Option B”"); `queued` it is only in this browser's queue; `switched` another design was opened
 *   meanwhile (else the open one was edited)
 * @returns {string}
 */
export function madeNotOpenedLine({ made, queued, switched }) {
    const why = switched ? 'another design was opened meanwhile'
        : 'the open design was edited meanwhile — those edits are still here, not saved';
    return `${made} is in the list${queued ? `, saved in this browser — it uploads the next time the Link Designer is open here with a connection` : ''}. `
        + `It was not opened, because ${why}.`;
}

/**
 * Our own delete of the open design, with a shortlisted proposal opened in its place: why a proposal, and not a design.
 * @param {string} outcome  the delete's own line (`deleteOutcomeLine`)
 * @param {Array<{ name: string }>} designs  the saved designs left in the list — every one still saving
 * @returns {string}
 */
export function proposalInPlaceLine(outcome, designs) {
    return `${outcome} ${designs.length === 0 ? 'No saved design is left'
        : designs.length === 1 ? `“${designs[0].name}” is still saving` : 'The other designs are still saving'}, so a shortlisted proposal is open.`;
}

/**
 * The old-length designs' move to Recently deleted, said at once: how many are there, and how many could not be moved —
 * BOTH when both are true, so a refusal is never silent (owner's call, 16 Dec 2026: a failed one reappeared in the list
 * without a word).
 * @param {number} binned  moved (or moving) to the bin
 * @param {number} failed  moves that failed, left in the list
 * @returns {{ msg: string, kind: 'ok'|'err' }}  an empty `msg` when there is nothing to say
 */
export function oldLengthBinLine(binned, failed) {
    const drawn = `drawn for the ${PREVIOUS_LINK_LENGTH}-line link`;
    const moved = binned
        ? `${binned} design${binned === 1 ? '' : 's'} ${drawn} ${binned === 1 ? 'is' : 'are'} in Recently deleted — restore from there if you still need ${binned === 1 ? 'it' : 'them'}.`
        : '';
    const stuck = !failed ? ''
        : binned ? `${failed} could not be moved, so ${failed === 1 ? 'it is' : 'they are'} still in your list.`
        : `${failed === 1 ? 'A design' : `${failed} designs`} ${drawn} could not be moved to Recently deleted, so ${failed === 1 ? 'it is' : 'they are'} still in your list.`;
    return { msg: [moved, stuck].filter(Boolean).join(' '), kind: failed ? 'err' : 'ok' };
}

/**
 * The question when a save meets a version saved since this page opened. Your OWN name is another tab or device, or
 * an unchecked rename: there is no "them".
 * @param {{ by: string, at: any }} c  who saved it, and when (a Firestore timestamp, or nothing usable)
 * @param {string|null} currentUser
 * @returns {{ title: string, message: string, confirmLabel: string, danger: boolean }}
 */
export function overwriteQuestion(c, currentUser) {
    // `formatClock`, never toLocaleTimeString, which can fall back to 12-hour beside a save row in 24.
    const at = c.at?.toDate?.();
    const when = at instanceof Date && !Number.isNaN(at.getTime()) ? formatClock(at) : '';
    const mine = c.by === currentUser;
    return {
        title: mine ? 'This design changed' : 'Someone else saved',
        message: (mine
            ? `A different version was saved${when ? ` at ${when}` : ''} after you opened this page — from another tab or device, or by a rename this page could not confirm with the server.\n\nSave anyway and replace that version?`
            : `${c.by} saved a different version${when ? ` at ${when}` : ''} after you opened this page.\n\nSave anyway and replace their changes?`),
        confirmLabel: 'Replace',
        danger: true,
    };
}

/**
 * The question when a save finds its design deleted by somebody else: binned (`data`, its deleted document), or
 * removed for good (null). The work is offered as a NEW design, never written over their delete.
 * @param {{ deletedBy?: string } | null | undefined} data
 * @returns {{ title: string, message: string, confirmLabel: string, cancelLabel: string }}
 */
export function deletedElsewhereQuestion(data) {
    const by = (data?.deletedBy || '').trim();
    return {
        title: 'This design was deleted',
        message: (data ? `${by || 'Someone'} deleted this design while you had it open. It is in Recently deleted.`
            : 'Someone removed this design for good while you had it open.') + '\n\n' +
            'Your version can be saved as a NEW design so your work is not lost.',
        confirmLabel: 'Save mine as new',
        cancelLabel: 'Not now',
    };
}

/**
 * After "Replace" is declined: keep both. Worded like the dialog it answers.
 * @param {{ by?: string }|null|undefined} c  the version that stays
 * @param {string|null} currentUser
 * @returns {{ title: string, message: string, confirmLabel: string, cancelLabel: string }}
 */
export function keepBothQuestion(c, currentUser) {
    return {
        title: 'Keep your version too?',
        message: `${c?.by === currentUser ? 'That' : 'Their'} version stays as it is. Yours can be saved as a NEW design, so nothing is lost either way.`,
        confirmLabel: 'Save mine as new',
        cancelLabel: 'Not now',
    };
}

/** The service worker has a new version and the page holds unsaved work. The work is kept as a draft and offered back,
 *  so the reload is not a discard — and once answered, the browser's own "Leave site?" must not ask again. */
export const UPDATE_RELOAD_QUESTION = Object.freeze({
    title: 'Update available',
    message: 'Reload to apply the update? Your unsaved changes are kept in this browser, and you’ll be asked whether to restore them.',
    confirmLabel: 'Reload',
});

/**
 * Save a copy as… with unsaved work: deliberately NOT "changes will be lost" — the work goes INTO the copy and the
 * original goes back to its last save (link-designer.md → Every way of losing unsaved work).
 * @param {string} name  the open design's name; may be empty
 */
export const saveCopyQuestion = (name) => ({
    title: 'Save a copy as…',
    message: `Your unsaved changes will go into the copy, and “${name || 'this design'}” will go back to its last save. Save the copy anyway?`,
    confirmLabel: 'Save copy',
});

/**
 * Delete. With unsaved work it SAVES first rather than warns (the bin keeps the last SAVED version); without, it says
 * where the design goes — and no countdown, because the bin is permanent and a deadline in copy is a promise.
 * @param {string} name @param {boolean} dirty
 */
export const deleteQuestion = (name, dirty) => (dirty ? {
    title: 'Delete design',
    message: `“${name}” has unsaved changes.\n\nRecently deleted keeps the last saved version, so those changes would be lost.\n\nSaving first means the deleted copy has everything — restoring it brings back what is on screen now.`,
    confirmLabel: 'Save, then delete',
    danger: true,
} : {
    title: 'Delete design',
    message: `Delete “${name}”?\n\nIt moves to Recently deleted, where it stays until someone restores it or removes it for good.`,
    confirmLabel: 'Delete',
    danger: true,
});

/** A design under way: being made, copied, deleted. @param {'create'|'copy'|'delete'} what @param {string} name */
export function underWayLine(what, name) {
    return what === 'create' ? `Creating “${name}”…` : what === 'copy' ? `Saving a copy as “${name}”…` : `Deleting “${name}”…`;
}

/** Delete or open pressed for a design whose save is still in flight. @param {string} name @param {'delete'|'open'} action */
export const stillSavingLine = (name, action) => `“${name}” is still saving — ${action} it ${action === 'open' ? 'again ' : ''}once its save has finished.`;

/** "Save, then delete", whose save ended somewhere else (declined, deleted elsewhere, forked into a copy). @param {string} name */
export const notDeletedLine = (name) => `Couldn’t save “${name}”, so nothing was deleted.`;

/** The open design was edited while its delete was in flight: the edits stay, as a NEW unsaved design. @param {string} outcome */
export const editedWhileDeletedLine = (outcome) => `${outcome} What you changed while it was being deleted is still here, not saved — Save keeps it as a new design.`;

/** A design that is gone (binned or removed) while it is still OPEN: the way to keep the work is said too.
 *  @param {string} line  the rename's or delete's own refusal */
export const stillOnScreenLine = (line) => `${line} What is on screen is still here — Save a copy as… keeps it.`;

/** A save refused, its work still on screen. Not "Refreshing the page would discard them": a hidden page keeps it. */
export const NOT_SAVED_STILL_HERE = 'Not saved — your changes are still here. Save asks again, and can keep them as a new design.';

/**
 * A save that landed while the designer went on editing: what landed is saved, the later edits are not.
 * @param {boolean} queued  only in this browser's queue
 */
export const savedButLaterLine = (queued) => `${queued ? 'Saved in this browser' : '✓ Saved'} — your later changes are not saved yet`;

/**
 * A save that met a conflict or a deletion after the page moved on to another design: nothing was written.
 * @param {string} name @param {'conflict'|'deleted-elsewhere'} status
 */
export const notSavedMovedOnLine = (name, status) => `“${name}” was not saved — it ${status === 'conflict' ? 'changed elsewhere while saving. Open it to check.' : 'was deleted elsewhere while saving.'}`;

/** A save queued in this browser that the server refused, for a design not open now. @param {string|undefined} name */
export const queuedRefusedNotOpenLine = (name) => `${name ? `“${name}”` : 'A design'} was not saved — the server refused the save made in this browser. Open it to save it again.`;

/** A first save's name, asked before "Saving…": a cancel is not a failure. @param {string} defaultValue */
export const nameFirstSavePrompt = (defaultValue) => ({
    title: 'Name this design',
    message: 'Colleagues will see this name in the list. You can rename it later.',
    defaultValue,
    confirmLabel: 'Save',
});

// @ts-check
/**
 * link-designer-action-words.js — what the Link Designer's design actions SAY: the save row's queued and refused lines,
 * the questions the save conversation asks, and the status lines a create, a copy, a delete and the old-length bin
 * leave behind. Pure: no DOM, no Firebase.
 *
 * Owns the words and the choices between them — whose version "someone else saved" names, whether a queued design says
 * it uploads later, which of three sentences says why a proposal is open after a delete, how many designs an old-length
 * move names — each tested in link-designer-action-words.test.mjs.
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
 * The old-length designs' move to Recently deleted, said at once: how many are there, else how many could not be moved.
 * @param {number} binned  moved (or moving) to the bin
 * @param {number} failed  moves that failed, left in the list
 * @returns {{ msg: string, kind: 'ok'|'err' }}  an empty `msg` when there is nothing to say
 */
export function oldLengthBinLine(binned, failed) {
    const msg = binned
        ? `${binned} design${binned === 1 ? '' : 's'} drawn for the ${PREVIOUS_LINK_LENGTH}-line link ${binned === 1 ? 'is' : 'are'} in Recently deleted — restore from there if you still need ${binned === 1 ? 'it' : 'them'}.`
        : failed ? `${failed === 1 ? 'A design' : `${failed} designs`} drawn for the ${PREVIOUS_LINK_LENGTH}-line link could not be moved to Recently deleted, so ${failed === 1 ? 'it is' : 'they are'} still in your list.` : '';
    return { msg, kind: binned || !failed ? 'ok' : 'err' };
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

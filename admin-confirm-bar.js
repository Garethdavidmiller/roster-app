// @ts-check
/**
 * admin-confirm-bar.js — the "are you sure?" bar on admin.html, fixed at the foot of the page: "This takes them over
 * their allowance" with Save anyway / Cancel, and, for the master admin alone, a broken shift rule they may override, with
 * Override and save / Cancel (admin-week-save-flow.js). Built by admin-app.js.
 *
 * Owns: whose question the bar is asking, what "Save anyway" then does (the week grid's held batch, or the asking
 * card's own resume), and where focus goes.
 * Does NOT own: whether a save is over the allowance or breaks a rule (each asking card decides that and ASKS), who may
 * override, or the write.
 * Tests: admin-confirm-bar.test.mjs.
 *
 * ── WHOSE QUESTION THE BAR IS ASKING ──
 * Four cards share one bar: the week grid, Annual Leave, Absence and Saved Changes. A card takes down only its OWN
 * question (`hide(card)`), or editing an AL range would dismiss the week grid's unanswered; a member change, Cancel
 * and Save anyway end it for everybody (`hide()`).
 *
 * ── THE HELD BATCH CARRIES ITS OWN RECEIPT ──
 * The week grid's batch arrives WITH the staged days its plan leaves alone (`skipped`) and which still hold leave
 * (`kept`), so the receipt names them. They are dropped with the batch, so a hidden bar cannot hand a stale list to a
 * later save.
 *
 * ── A QUESTION ASKED ON OLD FIGURES IS ASKED AGAIN ──
 * The clerks' allowances can land after the bar is up (admin-override-store.js → `onAllowanceFiguresSettled`), and
 * the LEAVE ON RECORD can change under it, from another card (owner decision). `recheck()` runs the asker's own check
 * again and shows the new answer. When the booking now fits, the bar says so and keeps the save held: nothing is
 * saved that was not pressed for, and nothing pressed for is thrown away.
 *
 * ── THE BUTTON IS DISARMED WHILE THE BAR GOES ──
 * The bar slides out over 0.25s and stays hit-testable, so a tap could reach the range branch unchecked. Hiding
 * disables Save anyway, and so does pressing it, against a double tap; `show` re-arms it.
 *
 * ── ESCAPE IS CANCEL, WHILE THE BAR IS THE TOPMOST QUESTION ──
 * As Escape declines every question on the page. Only while the bar is up and nothing above it owns that Escape
 * (`escapeTakenElsewhere`: a dialog, the drawer, a picker sheet, the unsaved banner): one key answers one question.
 *
 * ── THE KEYBOARD GOES BACK TO THE ASKER, NOT DOWN WITH THE BAR ──
 * "Save anyway" is disabled and hidden by its own press, so focus left on it is lost. Before the bar goes, focus
 * returns to the control that asked; when the week grid's save has disabled that control too, it goes on to the
 * receipt line (`receipt`), as the sticky bar's Save does (admin-week-editor.js, "THE BAR GOING DOES NOT TAKE THE
 * KEYBOARD WITH IT"). A range card, or a delete, moves focus itself after its own work.
 */

import { STILL_SAVING_LINE } from './slow-save.js';

const SAVE_ANYWAY = 'Save anyway';
/** The button on a question about removing records. */
export const DELETE_ANYWAY = 'Delete anyway';
/** What each says once a re-check finds the booking fits: there is nothing left to do "anyway".
 *  @type {Readonly<Record<string, string>>} */
const FITS = Object.freeze({ [SAVE_ANYWAY]: 'Save', [DELETE_ANYWAY]: 'Delete' });

/** @typedef {'week'|'al'|'sick'|'saved'} BarOwner */
/** @typedef {{ toSave: any[], toDelete: any[], skipped?: string[], kept?: string[] }} HeldBatch */
/** @typedef {() => ({ headline: string, detail: string }|null)} Recheck  the asker's check, run again */
/**
 * One question. The week grid hands its held save (`batch`), or for an override its whole save to run again (`resume`);
 * any other card names itself (`owner`) and hands what "Save anyway" runs (`resume`). `yes`: the button's words, or
 * `DELETE_ANYWAY` for a question about removing (red, as every act that removes); `onCancel`: what a Cancel then says.
 * @typedef {{ msg: string, sub: string, yes?: string, onCancel?: () => void, recheck?: Recheck|null } & ({ batch: HeldBatch, owner?: 'week', resume?: undefined }
 *   | { batch?: undefined, owner: BarOwner, resume: () => unknown })} BarQuestion
 */
/** What the bar says when the booking now fits, beside the button's own word (`FITS`). */
const RECHECK_FITS = Object.freeze({ msg: 'Checked again: this is now within the allowance',
    sub: (/** @type {string} */ act) => `Select ${act} to go ahead, or Cancel.` });

/**
 * Build the bar's controller and wire its two buttons.
 * @param {{
 *   bar: HTMLElement, msgEl: HTMLElement, subEl: HTMLElement,
 *   saveAnywayBtn: HTMLButtonElement, cancelBtn: HTMLElement,
 *   activeElement: () => Element|null, body: Element,
 *   fallbackOpener: (owner: BarOwner) => HTMLElement|null,
 *   beforeShow?: () => void,
 *   isSaveInFlight: () => boolean, onBusy: (msg: string) => void,
 *   saveBatch: (toSave: any[], toDelete: any[], skipped: string[], kept: string[]) => any,
 *   afterCancel?: () => void,
 *   keyTarget?: EventTarget, escapeTakenElsewhere?: () => boolean,
 *   receipt?: () => HTMLElement|null,
 * }} deps
 *   `fallbackOpener` — the ASKING card's own control, where Cancel returns when nothing was focused (Safari focuses
 *     no button on a tap). `beforeShow` — an earlier success line's fade must not take the question down.
 *     `keyTarget` — where Escape is heard. `receipt` — the week grid's receipt line.
 * @returns {{ show: (q: BarQuestion) => void,
 *            hide: (onlyFor?: BarOwner) => void, owner: () => BarOwner|null, recheck: () => void }}
 */
export function createConfirmBar(deps) {
    const { bar, msgEl, subEl, saveAnywayBtn, cancelBtn } = deps;
    /** @type {BarOwner|null} */ let owner = null;
    /** @type {HeldBatch|null} */ let batch = null;
    /** @type {(() => void)|null} */ let resume = null;
    /** @type {HTMLElement|null} */ let opener = null;
    /** @type {Recheck|null} */ let again = null;
    /** @type {(() => void)|null} */ let declined = null;
    let act = '';

    /** Ask. @param {BarQuestion} q */
    function show({ msg, sub, yes = SAVE_ANYWAY, batch: held, resume: onAnyway, owner: asker = 'week', recheck: check = null, onCancel }) {
        owner = asker;
        again = check;
        declined = onCancel ?? null;
        deps.beforeShow?.();
        batch = held ? { toSave: held.toSave, toDelete: held.toDelete ?? [], skipped: held.skipped ?? [], kept: held.kept ?? [] } : null;
        resume = onAnyway ?? null;
        msgEl.textContent = msg;
        subEl.textContent = sub;
        act = saveAnywayBtn.textContent = yes;
        saveAnywayBtn.classList.toggle('al-confirm-yes--delete', yes === DELETE_ANYWAY);
        saveAnywayBtn.disabled = false;
        // The control that asked, which Cancel goes back to.
        const asked = deps.activeElement();
        opener = asked && asked !== deps.body ? /** @type {HTMLElement} */ (asked) : deps.fallbackOpener(owner);
        bar.classList.add('visible');
        subEl.tabIndex = subEl.scrollHeight > subEl.clientHeight ? 0 : -1;   // warnings that scroll are reached by the keyboard too
        saveAnywayBtn.focus();
    }

    /** Take the question down — or, given a card, only that card's question. @param {BarOwner} [onlyFor] */
    function hide(onlyFor) {
        if (onlyFor && owner && onlyFor !== owner) return;
        owner = null;
        bar.classList.remove('visible');
        batch = null;
        resume = null;
        again = null;
        declined = null;
        saveAnywayBtn.disabled = true;
    }

    /** Whether `el` can take the keyboard. @param {HTMLElement|null} el */
    const canHold = (el) => !!el?.isConnected && !(/** @type {any} */ (el)).disabled;

    saveAnywayBtn.addEventListener('click', async () => {
        if (saveAnywayBtn.disabled) return;
        // ONE WRITE AT A TIME, from this button too.
        const week = owner === 'week';
        if (week && deps.isSaveInFlight()) return deps.onBusy(STILL_SAVING_LINE);
        saveAnywayBtn.disabled = true;
        // Before the bar goes, never left on this hidden button (header).
        const asker = opener;
        if (canHold(asker)) /** @type {HTMLElement} */ (asker).focus({ preventScroll: true });
        if (week) {
            const held = batch, rerun = resume;
            hide();
            if (held) await deps.saveBatch(held.toSave, held.toDelete, held.skipped ?? [], held.kept ?? []);
            else await rerun?.();
            if (owner) return;   // an override led to the allowance question, which has the keyboard
            // The save disabled the control that asked: its receipt takes the keyboard, unless something has already
            // put it somewhere real.
            const now = deps.activeElement();
            const lost = !now || now === deps.body || now === saveAnywayBtn || (now === asker && !canHold(asker));
            const line = deps.receipt?.() ?? null;
            if (lost && line?.isConnected && line.textContent?.trim()) line.focus({ preventScroll: true });
        } else {
            const onAnyway = resume;
            hide();
            onAnyway?.();
        }
    });

    function cancel() {
        const say = declined;
        hide();
        deps.afterCancel?.();
        if (canHold(opener)) /** @type {HTMLElement} */ (opener).focus();
        say?.();
    }
    cancelBtn.addEventListener('click', cancel);

    // Heard in the CAPTURE phase, so the bar asks what is open BEFORE the drawer or banner closes on the same key:
    // asked after, one Escape would answer two questions.
    deps.keyTarget?.addEventListener('keydown', (e) => {
        const key = /** @type {KeyboardEvent} */ (e);
        if (key.key !== 'Escape' || !owner || key.defaultPrevented || deps.escapeTakenElsewhere?.()) return;
        cancel();
    }, true);

    /** Ask the showing question again and say its answer. A bar that is down, or whose asker handed no re-check, is
     *  left as it is. */
    function recheck() {
        if (!again) return;
        let q;
        try { q = again(); } catch (err) { console.error('[Admin] re-check failed:', err); return; }
        const fits = FITS[act] ?? act;
        saveAnywayBtn.textContent = q ? act : fits;
        msgEl.textContent = q ? q.headline : RECHECK_FITS.msg;
        subEl.textContent = q ? q.detail : RECHECK_FITS.sub(fits);
    }

    return { show, hide, owner: () => owner, recheck };
}

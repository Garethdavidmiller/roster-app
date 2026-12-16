// @ts-check
/**
 * admin-confirm-bar.js — the over-allowance question on admin.html: "This takes them over their allowance"
 * with Save anyway / Cancel, fixed at the foot of the page.
 *
 * Owns: whose question the bar is asking, what "Save anyway" then does (the week grid's held batch,
 *   or the asking card's own resume), and where Cancel sends focus.
 * Does NOT own: whether a save is over the allowance (admin-al-week-save.js, admin-al.js, admin-sick.js,
 *   admin-saved-changes.js and admin-period-delete.js each decide that and ASK), or the write itself.
 * Edit here for: how the bar is shown, answered or taken down. Built by admin-app.js, which hands it the
 *   page's elements and what a save does. Tested by admin-confirm-bar.test.mjs.
 *
 * ── WHOSE QUESTION THE BAR IS ASKING ─────────────────────────────────────────────────────────────
 *
 * Four cards share one bar — the week grid, Annual Leave, Absence and Saved Changes. A card takes down only
 * its OWN question (`hide(card)`), or editing an AL range would dismiss the week grid's question unanswered;
 * a member change, Cancel and Save anyway clear whatever is showing (`hide()`), because each of those ends
 * the question for everybody. That ownership is the rule this module holds, testable without a page.
 *
 * ── THE HELD BATCH CARRIES ITS OWN RECEIPT ──────────────────────────────────────────────────────
 *
 * The week grid's batch arrives WITH the staged days its plan leaves alone (`skipped`) and which of those
 * still hold leave (`kept`), so the receipt "Save anyway" produces names them, never a silent drop. They
 * travel through `show` with the batch and are dropped with it: a later save answers for itself, and a hidden
 * bar cannot hand a stale list to the next one.
 *
 * ── A QUESTION ASKED ON FIGURES THE PAGE HAD NOT GOT IS ASKED AGAIN WHEN THEY ARRIVE ───────────
 *
 * The clerks' allowances can land after the bar is up (admin-override-store.js →
 * `onAllowanceFiguresSettled`), and a bar raised against the code's figure — over, or "couldn't be checked" —
 * then states figures that are no longer the page's. The asker hands `recheck`, its own check run again;
 * `recheck()` asks it and puts the new answer on the bar. When the booking now fits, the bar says so and
 * keeps the save held: nothing is saved that the admin did not press for, and nothing they pressed for is
 * thrown away. The same holds when the LEAVE ON RECORD changes under the question — a range booked or a day
 * deleted on another card while it is up (owner, 16 Dec 2026): the page asks `recheck('records')`.
 *
 * ── THE BUTTON IS DISARMED WHILE THE BAR GOES ───────────────────────────────────────────────────
 *
 * The bar slides out over 0.25s and stays hit-testable meanwhile, so a tap would fall through to the range
 * branch unchecked. Hiding disables Save anyway, and pressing it disables it first, so a double tap cannot
 * reach that branch either; `show` re-arms it.
 *
 * ── ESCAPE IS CANCEL, WHILE THE BAR IS THE TOPMOST QUESTION ─────────────────────────────────────
 *
 * The page's unsaved banner tells a keyboard user that Escape declines every question, so this one must too
 * (4 Dec 2026: it ignored the key, and the question looked stuck). Only while the bar is up, and only
 * when nothing above it owns that Escape (`escapeTakenElsewhere`): a dialog, the drawer or a picker sheet, which
 * each close on it themselves, or the unsaved banner, which sits above the bar and answers it "Keep editing".
 * One key answers one question.
 *
 * ── THE KEYBOARD GOES BACK TO THE ASKER, NOT DOWN WITH THE BAR ──────────────────────────────────
 *
 * "Save anyway" is disabled and hidden by its own press, so focus left on it was left nowhere: the next Tab
 * began from the bar's place in the document, near the top of the page. Before the bar goes, focus goes back to
 * the control that asked, as Cancel's does; and when the week grid's save, which is awaited here, has disabled
 * that control too, on to the save's receipt line (`receipt`), as the sticky bar's Save does (admin-week-editor.js,
 * "THE BAR GOING DOES NOT TAKE THE KEYBOARD WITH IT"). A range card's save runs from its own click, so the card
 * hands the keyboard on itself (admin-range-booking.js); a delete's resume moves focus after its delete as it
 * always has.
 */

/** @typedef {'week'|'al'|'sick'|'saved'} BarOwner */
/** @typedef {{ toSave: any[], toDelete: any[], skipped?: string[], kept?: string[] }} HeldBatch */
/** @typedef {() => ({ headline: string, detail: string }|null)} Recheck  the asker's check, run again */
/** What the bar says when a question asked again finds the booking now fits. "Go ahead", not "record it": a Saved
 *  Changes or Recorded-dates delete asks this bar too, and a deletion records nothing. */
const RECHECK_FITS = Object.freeze({ msg: 'Now checked against the clerks’ leave sheet: within the allowance',
    sub: 'Select Save anyway to go ahead, or Cancel.' });
/** …and when what changed was the leave ON RECORD (a range booked, or a day deleted, while the question was up), not
 *  the clerks' figures: the bar must not claim a check of the sheet that did not happen (shell audit, 16 Dec 2026). */
const RECHECK_FITS_RECORDS = Object.freeze({ msg: 'Checked again on the leave now on record: within the allowance',
    sub: RECHECK_FITS.sub });

/**
 * Build the bar's controller and wire its two buttons.
 * @param {{
 *   bar: HTMLElement, msgEl: HTMLElement, subEl: HTMLElement,
 *   saveAnywayBtn: HTMLButtonElement, cancelBtn: HTMLElement,
 *   activeElement: () => Element|null, body: Element,
 *   fallbackOpener: (o: { batch: boolean, resume: boolean, owner: BarOwner }) => HTMLElement|null,
 *   beforeShow?: () => void,
 *   isSaveInFlight: () => boolean, onBusy: (msg: string) => void,
 *   saveBatch: (toSave: any[], toDelete: any[], skipped: string[], kept: string[]) => any,
 *   resumeDefault: () => void,
 *   afterCancel?: () => void,
 *   keyTarget?: EventTarget, escapeTakenElsewhere?: () => boolean,
 *   receipt?: () => HTMLElement|null,
 * }} deps
 *   `fallbackOpener` — the control Cancel returns to when nothing was focused (Safari focuses no button
 *   on a tap): the ASKING card's own control, keyed on `owner` — never guessed from whether a resume was
 *   handed, which a Recorded-dates or Saved Changes delete hands too (shell audit B2, 16 Dec 2026). `beforeShow` — an earlier
 *   success line's fade must not take the question down. `resumeDefault` — the Annual Leave card's
 *   "Save anyway" (admin-al.js), run when the asker handed no resume of its own. `keyTarget` — where
 *   Escape is heard (the document); `escapeTakenElsewhere` — true while something above the bar owns
 *   Escape (header). `receipt` — the week grid's receipt line, where focus goes after its save when the
 *   control that asked can no longer hold it (header).
 * @returns {{ show: (q: { msg: string, sub: string, batch?: HeldBatch|null, resume?: (() => void)|null, owner?: BarOwner,
 *              recheck?: Recheck|null }) => void,
 *            hide: (onlyFor?: BarOwner) => void, owner: () => BarOwner|null, recheck: (cause?: 'figures'|'records') => void }}
 */
export function createConfirmBar(deps) {
    const { bar, msgEl, subEl, saveAnywayBtn, cancelBtn } = deps;
    /** @type {BarOwner|null} */ let owner = null;
    /** @type {HeldBatch|null} */ let batch = null;
    /** @type {(() => void)|null} */ let resume = null;
    /** @type {HTMLElement|null} */ let opener = null;
    /** @type {Recheck|null} */ let again = null;

    /**
     * Ask. `batch` is the week grid's held save; without one, "Save anyway" runs `resume`, or the AL
     * card's own when there is none. `owner` defaults to the week grid for a batch, else the AL card.
     * @param {{ msg: string, sub: string, batch?: HeldBatch|null, resume?: (() => void)|null, owner?: BarOwner, recheck?: Recheck|null }} q
     */
    function show({ msg, sub, batch: held = null, resume: onAnyway = null, owner: asker, recheck: check = null }) {
        owner = asker ?? (held ? 'week' : 'al');
        again = check;
        deps.beforeShow?.();
        batch = held ? { toSave: held.toSave, toDelete: held.toDelete ?? [], skipped: held.skipped ?? [], kept: held.kept ?? [] } : null;
        resume = onAnyway;
        msgEl.textContent = msg;
        subEl.textContent = sub;
        saveAnywayBtn.disabled = false;   // re-arm (a press disables it to block a double tap)
        // The Save that asked, which Cancel goes back to — on Safari, which focuses no button on a tap, the fallback.
        const asked = deps.activeElement();
        opener = asked && asked !== deps.body ? /** @type {HTMLElement} */ (asked) : deps.fallbackOpener({ batch: !!held, resume: !!onAnyway, owner });
        bar.classList.add('visible');
        saveAnywayBtn.focus();
    }

    /** Take the question down — or, given a card, only when the question showing is that card's.
     *  @param {BarOwner} [onlyFor] */
    function hide(onlyFor) {
        if (onlyFor && owner && onlyFor !== owner) return;
        owner = null;
        bar.classList.remove('visible');
        batch = null;
        resume = null;
        again = null;
        saveAnywayBtn.disabled = true;   // disarmed through the slide-out (header)
    }

    /** Whether `el` can take the keyboard: still on the page and not disabled. @param {HTMLElement|null} el */
    const canHold = (el) => !!el?.isConnected && !(/** @type {any} */ (el)).disabled;

    saveAnywayBtn.addEventListener('click', async () => {
        if (saveAnywayBtn.disabled) return;
        // ONE WRITE AT A TIME, this button too: a booking still sending holds the lock.
        if (batch && deps.isSaveInFlight()) return deps.onBusy('Another change is still saving — try again when it has finished.');
        saveAnywayBtn.disabled = true;
        // THE KEYBOARD GOES BACK TO THE ASKER BEFORE THE BAR GOES (header), never left on this hidden button.
        const asker = opener;
        if (canHold(asker)) /** @type {HTMLElement} */ (asker).focus({ preventScroll: true });
        if (batch) {
            const { toSave, toDelete, skipped = [], kept = [] } = batch;
            hide();
            await deps.saveBatch(toSave, toDelete, skipped, kept);
            // The save disabled the Save that asked (nothing left to save): its receipt takes the keyboard, unless
            // something on the way (the sticky bar's own hand-on) has already put it somewhere real.
            const now = deps.activeElement();
            const lost = !now || now === deps.body || now === saveAnywayBtn || (now === asker && !canHold(asker));
            const line = deps.receipt?.() ?? null;
            if (lost && line?.isConnected && line.textContent?.trim()) line.focus({ preventScroll: true });
        } else {
            // A range card — delegate to the card that asked, which owns its button and flag.
            const onAnyway = resume;
            hide();
            (onAnyway ?? deps.resumeDefault)();
        }
    });

    /** Cancel: the question ends, and focus goes back to the Save that asked, not a hidden button. */
    function cancel() {
        hide();
        deps.afterCancel?.();
        if (canHold(opener)) /** @type {HTMLElement} */ (opener).focus();
    }
    cancelBtn.addEventListener('click', cancel);

    // ESCAPE IS CANCEL while the bar is the topmost question (header). Heard in the CAPTURE phase, so the bar
    // asks what is open BEFORE the drawer or the unsaved banner closes on the same key: asked after, it would
    // find nothing above it and answer a second question with one Escape.
    deps.keyTarget?.addEventListener('keydown', (e) => {
        const key = /** @type {KeyboardEvent} */ (e);
        if (key.key !== 'Escape' || !owner || key.defaultPrevented || deps.escapeTakenElsewhere?.()) return;
        cancel();
    }, true);

    /** Ask the showing question again, on the figures the page holds now (header), and say its answer. A bar
     *  that is down (`hide` drops `again`), or whose asker handed no re-check, is left as it is. `cause` is what
     *  changed: the clerks' figures arriving ('figures', the default) or the leave on record ('records') — only
     *  the words for "now fits" differ.
     *  @param {'figures'|'records'} [cause] */
    function recheck(cause = 'figures') {
        if (!again) return;
        let q;
        try { q = again(); } catch (err) { console.error('[Admin] re-check failed:', err); return; }
        const fits = cause === 'records' ? RECHECK_FITS_RECORDS : RECHECK_FITS;
        msgEl.textContent = q ? q.headline : fits.msg;
        subEl.textContent = q ? q.detail : fits.sub;
    }

    return { show, hide, owner: () => owner, recheck };
}

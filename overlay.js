// @ts-check
/**
 * overlay.js — The overlay layer's front door: the shared scroll lock, the canonical lightbox (`createLightbox`), the
 * notice gate (`openNoticeIfClear`) and the in-app confirm/prompt dialogs. The rest of the layer is RE-EXPORTED below,
 * so everything imports from here (the Facade pattern):
 *   · overlay-history.js      — the Android Back stack, `whenHistorySettled`, `followLinkOutOf`
 *   · overlay-focus.js        — the Tab trap and the guard for focus moves no key reports
 *   · overlay-panel-scroll.js — a scrolling panel's "more below" fade and its pinned ✕
 *   · overlay-tap.js          — which taps close a lightbox, which were never aimed at it, and which leave the page
 *   · overlay-fade.js         — an overlay's fade out (`dismissOverlay` finishes through it; not re-exported)
 *   · card-collapse.js        — the collapsible card and the deep link that opens one by name
 * The dialogs stay here: they are createLightbox's clients, and moved out they would form a cycle
 * (import-graph.test.mjs).
 * Body scroll lock: iOS Safari ignores overflow:hidden on body, so the body is pinned position:fixed at the scroll
 * offset and restored on close (`.lb-open`, shared-overlays.css).
 */

export { initCardCollapse, openCardNamedByHash, openPlaceHere, placeOnPage, hasPlace, bringsPlace, landOnPlace } from './card-collapse.js';
import { _pushOverlayState, _isTopOverlay, _clearOverlayHistory, whenHistorySettled } from './overlay-history.js';
import { trapFocus, holdPageBehind, _guardFocus, _highestOpenLayer, _zOf } from './overlay-focus.js';
import { watchScrollFade, pinCloseButton } from './overlay-panel-scroll.js';
import { fadeOutOverlay } from './overlay-fade.js';
import { noteOpened, arriving, closeOnBackdropTap } from './overlay-tap.js';
export { pushEntry, _pushOverlayState, _isTopOverlay, _clearOverlayHistory, registerPopInterceptor, suppressNextPop, whenHistorySettled, followLinkOutOf } from './overlay-history.js';
export { trapFocus, holdPageBehind, letGoOfTheGone } from './overlay-focus.js';
export { closeOnBackdropTap, noteOpened, arriving, isPlainClick } from './overlay-tap.js';
export { watchScrollFade, pinCloseButton } from './overlay-panel-scroll.js';

/** The phone-sheet breakpoint (shared-overlays.css → BOTTOM SHEETS ON A PHONE). @type {string} */
const SHEET_QUERY = 'screen and (max-width: 600px)';
/**
 * Re-pin a panel's ✕ whenever the sheet breakpoint flips while it is open; returns the stop.
 * @param {Element|null|undefined} content
 * @returns {() => void}
 */
function repinOnSheetFlip(content) {
    if (!content || typeof matchMedia !== 'function') return () => {};
    const mq = matchMedia(SHEET_QUERY);
    const on = () => pinCloseButton(content);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
}

let _lbScrollY = 0;
// Depth-counted, because overlays nest. Once `.lb-open` is applied (position:fixed) window.scrollY reads 0, so a naive
// second lock would capture 0 and the inner unlock would strip the lock under the still-open outer overlay. Capture
// only on 0→1, restore on 1→0.
let _lbDepth = 0;

/** Lock body scroll for an open overlay. Nesting-safe. */
export function lockBodyScroll() {
    noteOpened();   // everything that opens over the page comes through here: a double tap is one gesture (overlay-tap.js)
    if (_lbDepth++ > 0) return;
    _lbScrollY = window.scrollY;
    document.body.style.setProperty('--lb-scroll-y', `-${_lbScrollY}px`);
    document.body.classList.add('lb-open');
}

/** Restore body scroll after an overlay closes. Only the outermost unlock restores. */
export function unlockBodyScroll() {
    // An UNBALANCED unlock at depth 0 (Android Back closes the drawer mid doc-fetch, then the fetch's own close unlocks
    // again) must do nothing, or it scrolls the reader to a stale offset.
    if (_lbDepth === 0) return;
    noteOpened();   // …and what it covered is under the finger: a double tap on a sheet's ✕ opened the day beneath it
    if (--_lbDepth > 0) return;
    document.body.classList.remove('lb-open');
    document.body.style.removeProperty('--lb-scroll-y');
    window.scrollTo(0, _lbScrollY);
}

/**
 * Open a one-time NOTICE only if nothing else is on screen; otherwise leave it for the next load. A notice is dismissed
 * once and never shown again, so it must never appear stacked with another overlay. Not opening leaves it UNSEEN and
 * UNARCHIVED, so it gets its turn. Exactly one per load is the point; which of two wins is not.
 * @param {{ open: (...a: any[]) => void }} lightbox - the createLightbox handle
 * @returns {boolean} true if it opened
 */
export function openNoticeIfClear(lightbox) {
    if (document.body.classList.contains('lb-open')) return false;
    lightbox.open();
    arriving();   // a tap already on its way was not meant for it
    return true;
}

/**
 * Close an overlay: remove .open, then once the fade ends remove .visible and unlock body scroll (overlay-fade.js holds
 * the fade's rules).
 *
 * @param {Element}  el                  - The .lb-overlay element
 * @param {object}   [opts]
 * @param {EventListener} [opts.onKey]   - document keydown listener to remove
 * @param {HTMLElement}  [opts.focusReturn]  - element to focus synchronously on close
 * @param {Function} [opts.afterClose]   - called once .visible is removed and scroll unlocked
 * @param {Function} [opts.backHandler]  - the close handler registered via _pushOverlayState, so THIS overlay's entry
 *   is dropped and a double-tap or non-topmost dismiss cannot pop another's
 */
export function dismissOverlay(el, { onKey, focusReturn, afterClose, backHandler } = {}) {
    _clearOverlayHistory(backHandler);
    if (onKey) document.removeEventListener('keydown', onKey);
    focusReturn?.focus();
    // The finisher is handed back, so a re-open DURING the fade completes this close first rather than being dropped.
    return fadeOutOverlay(el, () => { unlockBodyScroll(); afterClose?.(); });
}

/** Input types that raise no keyboard; any other input, and a textarea, is typed into. */
const _NO_KEYBOARD = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color', 'hidden']);
const _isTextEntry = (/** @type {any} */ el) => el?.tagName === 'TEXTAREA' || (el?.tagName === 'INPUT' && !_NO_KEYBOARD.has(String(el.type || 'text').toLowerCase()));

/**
 * Build a lightbox with the canonical lifecycle (CLAUDE.md's architecture table): focus save/restore, .visible → rAF →
 * .open + focus, scroll lock, Android Back, Escape, a Tab trap and a guard for focus moves Tab never sees, and a text
 * field focused in the tap. One factory so none can drift.
 * THREE EXCEPTIONS, THE FIRST TWO ONE DECISION: the drawer's `#navInfoLightbox` and `#navNoticesLightbox`
 * (nav-drawer-lightboxes.js) hand-roll this because they share the drawer's history entry; never migrate them (injected
 * at runtime, so overlay-parity.test.mjs cannot see them). The third is `#huddleViewer` (calendar-huddle-viewer.js),
 * full-bleed with no backdrop close. All three keep the first-frame rule by hand.
 * A backdrop tap (`closeOnBackdropTap`) and the ✕ close it. Prepare dynamic content BEFORE open(), or in onOpen.
 * @param {object} opts
 * @param {Element}   opts.overlay       - The .lb-overlay element
 * @param {Element}  [opts.content]      - The .lb-content card (focus-trap boundary; defaults to overlay)
 * @param {Element}  [opts.closeBtn]     - The .lb-close button
 * @param {Element|Function} [opts.initialFocus] - Element (or fn returning one) to focus on open instead of the panel
 * @param {Function} [opts.onOpen]       - Called with open()'s arguments before the overlay is shown
 * @param {Function} [opts.onClose]      - Called as the overlay starts closing (any close path)
 * @param {Function} [opts.afterClose]   - Called once a close has fully LANDED: the fade finished AND the popstate echo
 *   of its history.back() arrived. Only then is opening another overlay safe (`whenHistorySettled`).
 * @returns {{ open: () => void, close: () => Promise<void> }} — `close()` resolves at that same moment; a caller that
 *   acts on a close awaits it rather than a timer.
 */
export function createLightbox({ overlay, content, closeBtn, initialFocus, onOpen, onClose, afterClose }) {
    /** @type {Element|null} */
    let _focusReturn = null;
    // The in-flight close's finisher while the overlay fades out, so a re-open DURING the fade completes it and then
    // re-opens, instead of being silently dropped.
    /** @type {(() => void)|null} */
    let _pendingClose = null;
    /** The in-flight close's landing promise (fade AND history echo), handed back to a second close() during the
     *  fade. */
    /** @type {Promise<void>|null} */
    let _settling = null;
    /**
     * Counts opens, so a close knows whether a re-open SUPERSEDED it before it landed: its `afterClose` must not then
     * run against the open overlay.
     */
    let _openSeq = 0;
    /** Each retires one of this open's listeners; called on close. */
    let _stopScrollFade = /** @type {() => void} */ (() => {});
    let _stopRepin = /** @type {() => void} */ (() => {});
    let _stopFocusGuard = /** @type {() => void} */ (() => {});
    let _letPageBack = /** @type {() => void} */ (() => {});
    /** Which open's first frame is still wanted. A close moves it on, so a frame that runs after its close does
     *  nothing. */
    let _frameWanted = 0;

    /** @param {KeyboardEvent} e */
    function onKey(e) {
        // Only the TOPMOST overlay reacts, or one Escape closes them all and a BURIED overlay's trap drags Tab into a
        // dialog nobody can see. Fails open (`_isTopOverlay`). Guarded by overlay.test.mjs's two lightboxes.
        if (!_isTopOverlay(close)) return;
        if (e.key === 'Escape') { close(); return; }
        trapFocus(content ?? overlay, e);
    }

    function open(/** @type {any[]} */...args) {
        // A re-open during the close fade completes that close NOW, or a re-tap within ~0.5 s gets nothing.
        if (_pendingClose) { _pendingClose(); _pendingClose = null; }
        // Idempotent: a fast double-tap would push a second lockBodyScroll, never released.
        else if (overlay.classList.contains('visible')) return;
        // Supersedes a close not yet LANDED (see `close()`'s landing below).
        _openSeq++;
        _focusReturn = document.activeElement;
        onOpen?.(...args);
        lockBodyScroll();
        _pushOverlayState(close);
        overlay.classList.add('visible');
        pinCloseButton(content);   // now it has boxes to measure; still transparent until the frame below
        // …and again when the phone-sheet breakpoint flips (a rotation): a sheet and a dialog place it differently.
        _stopRepin = repinOnSheetFlip(content);
        _stopScrollFade = watchScrollFade(/** @type {HTMLElement|null} */ (content ?? null));
        _stopFocusGuard = _guardFocus(overlay, content ?? overlay, () => _isTopOverlay(close));   // after the push: already top
        _letPageBack = holdPageBehind(overlay);
        // A TEXT FIELD IS FOCUSED NOW, IN THE TAP: iOS raises its keyboard only for a focus made synchronously in the
        // gesture, and the frame below is not.
        const early = /** @type {any} */ (typeof initialFocus === 'function' ? initialFocus() : initialFocus);
        const focusedEarly = _isTextEntry(early) && (early.focus(), document.activeElement === early);
        const frame = _frameWanted;
        requestAnimationFrame(() => {
            // CLOSED BEFORE ITS FIRST FRAME (an Escape before a slow engine draws, a hidden tab): run late, this frame
            // faded the closing panel back in and dropped focus to <body>.
            if (frame !== _frameWanted) return;
            overlay.classList.add('open');
            if (focusedEarly) return;
            const explicit = /** @type {any} */ (typeof initialFocus === 'function' ? initialFocus() : initialFocus);
            // A NAMED TARGET THAT WILL NOT TAKE FOCUS COUNTS AS NONE. A disabled first row refuses `focus()`, which
            // left focus on the control behind the dialog, where Enter acts on the page.
            // A question opens at its first line: in larger text its tick box would scroll the message away.
            explicit?.focus?.({ preventScroll: !!explicit.closest?.('.dialog-words') });
            if (explicit && document.activeElement === explicit) return;
            // Default focus goes to the dialog PANEL (`tabindex="-1"`), NOT the ✕: Samsung/Android treat a programmatic
            // focus as focus-visible and drew a heavy ring round the ✕. Screen readers are still moved in.
            const panel = /** @type {HTMLElement|null} */ (content ?? null);
            if (panel) {
                if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
                panel.focus?.();
                return;
            }
            /** @type {any} */ (closeBtn)?.focus?.();
        });
        document.addEventListener('keydown', onKey);
    }

    function close() {
        // ALREADY CLOSING: do nothing. `close` is reachable four ways (✕, backdrop, Escape, Back), and a second run
        // during the fade unlocked the DEPTH-COUNTED scroll lock twice. TWO conditions: `_pendingClose` covers the
        // fade, the `visible` check REDUCED MOTION, where `dismissOverlay` finishes synchronously and returns null.
        if (_pendingClose) return _settling ?? Promise.resolve();
        if (!overlay.classList.contains('visible')) return _settling ?? Promise.resolve();
        _stopScrollFade();
        _stopRepin();
        _stopFocusGuard();
        _letPageBack();   // before focus goes back: a control behind an open dialog refuses it
        _frameWanted++;
        // A throwing onClose must NEVER strand the overlay, with the scroll locked and its Back entry orphaned.
        try { onClose?.(); } catch (e) { console.error('[overlay] onClose threw:', e); }
        // `close` as backHandler, so a double-tap on the ✕ drops only THIS lightbox's entry. The finisher is kept for a
        // re-open during the fade; afterClose clears it once the close lands naturally.
        /** @type {() => void} */ let fadeLanded = () => {};
        const fade = /** @type {Promise<void>} */ (new Promise(res => { fadeLanded = () => res(); }));
        _pendingClose = dismissOverlay(overlay, {
            onKey: /** @type {EventListener} */ (onKey),
            focusReturn: /** @type {HTMLElement|undefined} */ (_focusReturn ?? undefined),
            backHandler: close,
            afterClose: () => { _pendingClose = null; fadeLanded(); },
        });
        _focusReturn = null;
        // LANDED is the fade AND the history echo: a dialog opened on the fade alone would be popped by the echo.
        const echo = /** @type {Promise<void>} */ (new Promise(res => whenHistorySettled(() => res())));
        // A CLOSE THAT A RE-OPEN OVERTOOK IS NOT A CLOSE: its `afterClose` would undo the reopen's state (the doc
        // viewer's z-index). The promise still resolves, because a caller may be awaiting it.
        const seq = _openSeq;
        const landing = Promise.all([fade, echo]).then(() => {
            if (seq !== _openSeq) return;
            _settling = null;
            try { afterClose?.(); } catch (e) { console.error('[overlay] afterClose threw:', e); }
        });
        _settling = landing;
        return landing;
    }

    closeOnBackdropTap(overlay, close);
    closeBtn?.addEventListener('click', close);

    return { open, close };
}

// The ids for each dialog's aria-labelledby/-describedby.
let _dialogSeq = 0;

/**
 * Build and wire a confirm/prompt dialog through createLightbox. Resolves the caller's result.
 * @param {object}  o
 * @param {string}  o.message
 * @param {string} [o.title]
 * @param {string}  o.confirmLabel
 * @param {string|null} o.cancelLabel     - null: no Cancel button, for a report of something already done
 * @param {boolean} o.danger
 * @param {boolean} o.withInput            - render a text input (prompt) vs none (confirm)
 * @param {string} [o.defaultValue]        - initial input value (prompt)
 * @param {string} [o.placeholder]         - input placeholder (prompt)
 * @param {number} [o.maxLength]           - input maxlength (prompt)
 * @param {{ label: string, hint?: string, checked?: boolean }} [o.option] - one box under the message (`confirmWithOption`)
 * @param {(input: HTMLInputElement|null, box: HTMLInputElement|null) => any} o.resultOnConfirm
 * @param {{ label: string }} [o.other]     - a quiet second choice under the buttons (`confirmWithOption`)
 * @param {(box: HTMLInputElement|null) => any} [o.resultOnOther] - for that choice
 * @param {any}     o.resultOnCancel       - for the Cancel button
 * @param {any}     o.resultOnDismiss      - for a dismissal: the backdrop, Escape, Android Back
 * @returns {Promise<any>}
 */
function _openDialog(o) {
    return new Promise(resolve => {
        const seq   = ++_dialogSeq;
        const msgId = `mybDlgMsg${seq}`;
        const titleId = `mybDlgTitle${seq}`;

        const overlay = document.createElement('div');
        overlay.className = 'lb-overlay dialog-overlay';
        overlay.setAttribute('role', o.withInput ? 'dialog' : 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        // With NO title the message is the name alone: naming AND describing by one sentence read it out twice.
        if (o.title) {
            overlay.setAttribute('aria-labelledby', titleId);
            overlay.setAttribute('aria-describedby', msgId);
        } else {
            overlay.setAttribute('aria-labelledby', msgId);
        }

        const content = document.createElement('div');
        content.className = 'lb-content dialog-lb-content';

        if (o.title) {
            const h = document.createElement('h2');
            h.className = 'dialog-title';
            h.id = titleId;
            h.textContent = o.title;
            content.appendChild(h);
        }

        const p = document.createElement('p');
        p.className = 'dialog-message';
        p.id = msgId;
        p.textContent = o.message;   // never innerHTML (message can be arbitrary)
        // With an option the two scroll as ONE part: the message alone could shrink, so in larger text the option's hint
        // ran under the buttons and pushed the second choice off the card.
        const words = o.option ? document.createElement('div') : content;
        if (o.option) { words.className = 'dialog-words'; content.appendChild(words); }
        words.appendChild(p);

        /** @type {HTMLInputElement|null} */
        let input = null;
        if (o.withInput) {
            input = document.createElement('input');
            input.type = 'text';
            input.className = 'dialog-input';
            input.value = o.defaultValue ?? '';
            if (o.placeholder) input.placeholder = o.placeholder;
            if (o.maxLength)   input.maxLength = o.maxLength;
            input.setAttribute('aria-label', o.title || o.message);
            content.appendChild(input);
        }

        // The option, inside a <label> so the whole row is its touch target. Named by its label alone and DESCRIBED by its
        // hint. Unticked, so the variant is chosen, never inherited — but for the answer just given one question before.
        /** @type {HTMLInputElement|null} */
        let box = null;
        if (o.option) {
            const row = document.createElement('label');
            row.className = 'dialog-option';
            box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = o.option.checked === true;   // said, not assumed, so a test can hold it
            const name = document.createElement('span');
            name.id = `mybDlgOpt${seq}`;
            name.textContent = o.option.label;
            box.setAttribute('aria-labelledby', name.id);
            const text = document.createElement('span');
            text.className = 'dialog-option-text';
            text.appendChild(name);
            if (o.option.hint) {
                const hint = document.createElement('span');
                hint.className = 'dialog-option-hint';
                hint.id = `mybDlgOptHint${seq}`;
                hint.textContent = o.option.hint;
                text.appendChild(hint);
                box.setAttribute('aria-describedby', hint.id);
            }
            row.appendChild(box);
            row.appendChild(text);
            words.appendChild(row);
        }

        const actions = document.createElement('div');
        actions.className = 'dialog-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'dialog-btn dialog-btn-cancel';
        cancelBtn.textContent = o.cancelLabel ?? '';
        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'dialog-btn dialog-btn-confirm' + (o.danger ? ' danger' : '');
        confirmBtn.textContent = o.confirmLabel;
        // Cancel first, confirm last. A REPORT draws no Cancel: beside an outcome that has already happened, "Cancel"
        // reads as a way to undo it.
        if (o.cancelLabel !== null) actions.appendChild(cancelBtn);
        actions.appendChild(confirmBtn);
        content.appendChild(actions);
        // The second choice, LAST in reading order and quieter than both: the question is still the one above it.
        /** @type {HTMLButtonElement|null} */
        let otherBtn = null;
        if (o.other) {
            otherBtn = document.createElement('button');
            otherBtn.type = 'button';
            otherBtn.className = 'dialog-other';
            otherBtn.textContent = o.other.label;
            content.appendChild(otherBtn);
        }

        overlay.appendChild(content);
        document.body.appendChild(overlay);
        // ON TOP OF WHATEVER IS SHOWING: a dialog can open over a HIGHER layer (the picker sheet, the sign-in card),
        // and would be painted beneath it while holding the keyboard. The newest overlay is the top of the stack, so it
        // paints one above the highest layer showing, if one outranks it. (Not yet `.visible`, this is not counted.)
        const beneath = _highestOpenLayer();
        if (beneath > _zOf(overlay)) overlay.style.zIndex = String(beneath + 1);
        const stopFade = watchScrollFade(o.option ? words : p);

        let settled = false;
        // Until a button is pressed the dialog is being DISMISSED, which reads as Cancel unless the caller must tell
        // "not now" from "no": the unsaved-work offer, whose Cancel deletes the kept work (unsaved-draft.js).
        let result = o.resultOnDismiss;
        // ONE ANSWER PER DIALOG: the card is tappable through its close fade, and a second tap ran `onConfirm` twice or
        // confirmed a cancelled dialog. The first answer, a button or a dismissal, stands.
        let answered = false;
        /** @param {() => any} pick */
        const answer = (pick) => {
            if (answered) return;
            answered = true;
            // A throwing resultOnConfirm must never leave the dialog open and the Promise pending.
            try { result = pick(); } finally { lb.close(); }
        };

        const lb = createLightbox({
            overlay,
            content,
            // No `closeBtn`: Cancel is an ANSWER, wired below; createLightbox would resolve it as a dismissal.
            // Focus: the prompt's field; else the option, so Space ticks it; else the confirm button, EXCEPT a
            // destructive one, which opens on Cancel: on the red button one stray Enter removed the thing. A danger
            // REPORT (no Cancel) still focuses its one answer.
            initialFocus: () => input ?? box ?? (o.danger && o.cancelLabel !== null ? cancelBtn : confirmBtn),
            // Resolve when the close has LANDED, not in onClose. Callers chain dialogs, and an earlier resolve let the
            // next one push its Back entry while this close's history.back() was in flight, which popped the NEW entry.
            afterClose: () => { if (!settled) { settled = true; resolve(result); } },
            onClose: () => {
                answered = true;   // a dismissal is an answer too: no button may change it during the fade
                stopFade();
                // AFTER the fade: detached now, the node sends no transitionend and skips it.
                setTimeout(() => overlay.remove(), 500);
            },
        });

        const confirmAndClose = () => answer(() => o.resultOnConfirm(input, box));
        confirmBtn.addEventListener('click', confirmAndClose);
        cancelBtn.addEventListener('click', () => answer(() => o.resultOnCancel));
        otherBtn?.addEventListener('click', () => answer(() => o.resultOnOther?.(box)));
        // Enter submits, as in native prompt().
        input?.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); confirmAndClose(); }
        });

        lb.open();
        const scroller = o.option ? words : p;   // words longer than their window scroll for a keyboard too
        if (scroller.scrollHeight > scroller.clientHeight + 1) scroller.tabIndex = 0;
        // Nobody pressed anything to get these: a question whose dismissal is not its Cancel, and a report (no Cancel).
        if (o.resultOnDismiss !== o.resultOnCancel || o.cancelLabel === null) arriving();
    });
}

/**
 * Promise-based confirm(), as an app lightbox: true on confirm, false on Cancel; a DISMISSAL (backdrop, Escape, Back)
 * resolves `dismissResult`. ASYNC, so it cannot decide a synchronous `preventDefault()` (a navigation guard: intercept
 * always, then navigate on true) or a `beforeunload` (keep the native dialog).
 * @template [D=false]
 * @param {object} opts
 * @param {string}  opts.message
 * @param {string} [opts.title]
 * @param {string} [opts.confirmLabel='OK']
 * @param {string|null} [opts.cancelLabel='Cancel'] - null draws NO Cancel: a report of something already done
 * @param {boolean} [opts.danger=false]  - style the confirm button as destructive (e.g. Delete)
 * @param {() => void} [opts.onConfirm]  - run synchronously INSIDE the confirm tap, for work that needs the user
 *   gesture (window.open)
 * @param {D} [opts.dismissResult]       - what a dismissal resolves to (default false). For a question whose Cancel
 *   destroys something, so a tap meant for the page behind cannot: the unsaved-work offer passes null, and is asked
 *   again next load (unsaved-draft.js).
 * @returns {Promise<boolean|D>}
 */
export function confirmDialog({ message, title, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false, onConfirm, dismissResult }) {
    return _openDialog({
        message, title, confirmLabel, cancelLabel, danger,
        withInput: false,
        resultOnConfirm: () => { onConfirm?.(); return true; },
        resultOnCancel: false,
        resultOnDismiss: dismissResult === undefined ? false : dismissResult,
    });
}

/**
 * `confirmDialog` with ONE option: an unticked box under the message, for a variant the asker must choose on purpose
 * (Operations → Reset's "Their phone is lost or stolen"). A SEPARATE function, so `confirmDialog` keeps its boolean.
 *
 * `option` is the box as it stood when a choice was pressed, and FALSE on Cancel or a dismissal whatever it showed: a
 * caller can never act on a choice nobody confirmed. `option.checked` starts it ticked, for a question asked again. Focus
 * opens on the box, where Enter does nothing.
 *
 * `other` is a second, quieter way to do the same job, under the buttons (Operations → "Reset to their surname
 * instead"). It confirms nothing: it resolves `other: true` WITH the box as it stood, and the caller asks ITS question with
 * the box ticked the same way (`option.checked`): dropped, a reset asked for a LOST phone told that phone.
 * @param {object} opts
 * @param {string}  opts.message
 * @param {string} [opts.title]
 * @param {string} [opts.confirmLabel='OK']
 * @param {string} [opts.cancelLabel='Cancel']
 * @param {boolean} [opts.danger=false]
 * @param {{ label: string, hint?: string, checked?: boolean }} opts.option - the box's label, what ticking it changes, and
 *   `checked` for an answer carried over from the question before
 * @param {{ label: string }} [opts.other]
 * @returns {Promise<{ confirmed: boolean, option: boolean, other?: boolean }>}
 */
export function confirmWithOption({ message, title, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false, option, other }) {
    const declined = { confirmed: false, option: false };
    return _openDialog({
        message, title, confirmLabel, cancelLabel, danger, option, other,
        withInput: false,
        resultOnConfirm: (_input, box) => ({ confirmed: true, option: !!box?.checked }),
        resultOnOther: (box) => ({ confirmed: false, option: !!box?.checked, other: true }),
        resultOnCancel: declined,
        resultOnDismiss: declined,
    });
}

/**
 * Promise-based prompt(): the entered string on confirm, null on Cancel or a dismissal, as native prompt().
 * @param {object} opts
 * @param {string}  opts.message
 * @param {string} [opts.title]
 * @param {string} [opts.defaultValue='']
 * @param {string} [opts.placeholder]
 * @param {number} [opts.maxLength]
 * @param {string} [opts.confirmLabel='OK']
 * @param {string} [opts.cancelLabel='Cancel']
 * @returns {Promise<string|null>}
 */
export function promptDialog({ message, title, defaultValue = '', placeholder, maxLength, confirmLabel = 'OK', cancelLabel = 'Cancel' }) {
    return _openDialog({
        message, title, confirmLabel, cancelLabel, danger: false,
        withInput: true, defaultValue, placeholder, maxLength,
        resultOnConfirm: input => (input ? input.value : null),
        resultOnCancel: null,
        resultOnDismiss: null,
    });
}

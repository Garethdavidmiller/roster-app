// @ts-check
/**
 * unsaved-work.js — WHAT ON THIS PAGE WOULD BE LOST, asked of the parts that hold it.
 *
 * Not a list kept by hand in the page's coordinator, where a card that grows work of its own is simply missing: each
 * part REPORTS its own work here, the moment it is built, and the page asks this module.
 *
 * A part reports a STATE, not a yes/no: 'editing' (typed, not yet sent), 'saving' (sent, no answer yet), 'failed'
 * (refused: the work is still only on screen), 'unconfirmed' (the answer never came: it may have saved, and only the
 * screen says what was sent) or 'server' (a CLOUD FUNCTION is at work: leaving, or signing out, loses only its answer,
 * and the questions say so, page-session.js). Leaving loses every other. A part with nothing at risk answers null.
 */

/** @typedef {'editing'|'saving'|'failed'|'unconfirmed'|'server'} WorkState */

/** Each part's report, by its name. @type {Map<string, () => WorkState|null>} */
const parts = new Map();

/**
 * Report a part's work. A second report under the same name (a page started again after an in-place sign-in) replaces
 * the first. Returns what takes it off again.
 * @param {string} name  the part, as a person would name it: 'the Annual Leave sheet'
 * @param {() => WorkState|null} state  asked fresh at every question
 * @returns {() => void}
 */
export function reportWork(name, state) {
    parts.set(name, state);
    return () => { if (parts.get(name) === state) parts.delete(name); };
}

/**
 * Every part holding work now. A report that throws is taken as holding work: the answer must never be "nothing to
 * lose" because it could not ask.
 * @returns {Array<{ name: string, state: WorkState }>}
 */
export function workHeld() {
    /** @type {Array<{ name: string, state: WorkState }>} */
    const held = [];
    for (const [name, state] of parts) {
        /** @type {WorkState|null} */ let s;
        try { s = state(); } catch (err) { console.error(`[unsaved-work] ${name} could not say`, err); s = 'editing'; }
        if (s) held.push({ name, state: s });
    }
    return held;
}

/** Would leaving this page lose anything? @returns {boolean} */
export function workAtRisk() {
    return workHeld().length > 0;
}

/** Is a Cloud Function still at work for this page? `writesInFlight` (slow-save.js) counts only Firestore's. @returns {boolean} */
export function serverAtWork() {
    return workHeld().some(w => w.state === 'server');
}

/**
 * Is somebody part-way through signing in, or choosing the password a sign-in asks for? A reload nobody asked for
 * would throw that away. The boxes are asked for BY ID, never by `type="password"`: Show makes one a text box. An
 * attempt in flight is the card's busy Back link (login-overlay.js), NOT a disabled button, which the 30-second lock
 * disables too. The set-password step holds whether or not anything is typed: its one-shot marker is spent, so it
 * would come back asking for more.
 * @returns {boolean}
 */
export function signInUnderWay() {
    const card = document.getElementById('loginOverlay');
    const typed = ['#loginPassword', '#loginCode', '#loginNewPw', '#loginConfirmPw']
        .some(box => !!/** @type {HTMLInputElement|null|undefined} */ (card?.querySelector(box))?.value);
    return typed || !!card?.querySelector('.login-back--busy')
        || !!document.getElementById('pwForceOverlay')?.classList.contains('visible');
}

/** Tests only: forget every report. */
export function _resetUnsavedWorkForTest() { parts.clear(); }

// @ts-check
/**
 * unsaved-work.js — WHAT ON THIS PAGE WOULD BE LOST, asked of the parts that hold it.
 *
 * A page's "would leaving lose work?" must not be a list kept by hand in its coordinator: a card that grows work of
 * its own is simply not on it, and a link out loses that work without a word. So each part REPORTS its own work here,
 * the moment it is built, and the page asks this module: a card cannot be left off a list it writes itself onto.
 *
 * A part reports a STATE, not a yes/no, so the question can be asked of the work as it is: 'editing' (typed, not yet
 * sent), 'saving' (sent, no answer yet), 'failed' (refused: the work is still only on screen) or 'unconfirmed' (the
 * answer never came: it may have saved, and only the screen says what was sent). Every one of them is lost by leaving.
 * A part with nothing at risk answers null. The registry is the page's own — each page is its own document — so one
 * part's name never meets another page's.
 */

/** @typedef {'editing'|'saving'|'failed'|'unconfirmed'} WorkState */

/** Each part's report, by its name. @type {Map<string, () => WorkState|null>} */
const parts = new Map();

/**
 * Report a part's work. Called again under the same name (a page that starts again after an in-place sign-in), the
 * new report replaces the old one. Returns what takes it off again.
 * @param {string} name  the part, as a person would name it: 'the Annual Leave sheet'
 * @param {() => WorkState|null} state  asked fresh at every question
 * @returns {() => void}
 */
export function reportWork(name, state) {
    parts.set(name, state);
    return () => { if (parts.get(name) === state) parts.delete(name); };
}

/**
 * Every part holding work now, with what it holds. A report that throws is taken as holding work: a question about
 * leaving must never answer "nothing to lose" because it could not ask.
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

/**
 * Is somebody part-way through signing in, or choosing the password a sign-in asks for? A reload nobody asked for (a new
 * release, the signal coming back) would throw away a typed password, or an attempt already on its way, without a word.
 * The boxes are asked for BY ID, never by `type="password"`: Show makes one a text box. An attempt in flight is the card's
 * busy Back link (login-overlay.js), NOT a disabled button, which the 30-second lock disables too. The set-password step
 * holds whether or not anything is typed: it cannot be left, and its one-shot marker is spent, so it would come back
 * asking for more.
 * @returns {boolean}
 */
export function signInUnderWay() {
    const card = document.getElementById('loginOverlay');
    const typed = /** @type {HTMLInputElement|null|undefined} */ (card?.querySelector('#loginPassword'))?.value;
    return !!typed || !!card?.querySelector('.login-back--busy')
        || !!document.getElementById('pwForceOverlay')?.classList.contains('visible');
}

/** Tests only: forget every report. */
export function _resetUnsavedWorkForTest() { parts.clear(); }

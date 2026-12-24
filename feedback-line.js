// @ts-check
/**
 * feedback-line.js — a feedback line's fade: ONE per line, cancelled by every later write to it.
 *
 * Several cards write the same line (the range cards and the Recorded-dates deletes). With a timer per writer, a fade
 * started for an earlier message takes a later one down — an error, or a receipt meant never to time out. So the
 * pending fade is kept per element, here, and every writer of a shared line holds it before writing.
 * Does NOT own: what a line says (status-text.js). Tests: two-tap.test.mjs.
 */

/** Each feedback line's pending fade. */
const _fades = new WeakMap();

/**
 * Stop a feedback line's pending fade. Every writer of a shared line calls this before it writes.
 * @param {Element|null|undefined} el
 */
export function holdFeedback(el) {
    if (!el) return;
    clearTimeout(_fades.get(el));
    _fades.delete(el);
}

/**
 * Fade a feedback line back to `idleClass` after `ms`, replacing any fade already pending on it.
 * @param {Element|null|undefined} el @param {string} idleClass @param {number} ms
 */
export function fadeFeedback(el, idleClass, ms) {
    if (!el) return;
    holdFeedback(el);
    _fades.set(el, setTimeout(() => { _fades.delete(el); el.className = idleClass; }, ms));
}

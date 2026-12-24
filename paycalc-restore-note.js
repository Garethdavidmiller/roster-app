// @ts-check
/**
 * paycalc-restore-note.js — what a restore of pay figures leaves for the page it reloads into: the line that says it
 * worked, and what was here before, so it can be undone (paycalc-transfer-card.js).
 *
 * WHY sessionStorage, never localStorage: it is this tab's, and dies with it. In localStorage under the member's prefix
 * it would be counted as pay data and carried by the next backup; under any other name it would leave a second copy of
 * somebody's pay on the device for good.
 *
 * AN UNDO IS PROMISED ONLY ONCE IT IS HELD. `holdBefore` runs BEFORE the question and answers whether the browser kept
 * it, read back, so the question says "you can undo it" only where that is true. It is held under a key of its own until
 * the write is in: a second copy chosen and then cancelled must not cost the way back from the first.
 *
 * A NOTE IS ONE MEMBER'S: another member signing in in the same tab is shown nothing.
 * Tests: paycalc-restore-note.test.mjs.
 */

const NOTE_KEY = 'myb_pay_restore_note';
const HELD_KEY = 'myb_pay_restore_held';

/** @typedef {{ slug: string, line: string, before: Record<string, string>|null }} RestoreNote */

/** @param {string} key @param {unknown} value @returns {boolean} kept, by reading it back */
function keep(key, value) {
    try {
        const text = JSON.stringify(value);
        sessionStorage.setItem(key, text);
        return sessionStorage.getItem(key) === text;
    } catch { return false; }
}

/** @param {string} key */
function read(key) {
    try { return JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch { return null; }
}

/** @param {string} key */
function drop(key) {
    try { sessionStorage.removeItem(key); } catch { /* storage refused: there is nothing kept */ }
}

/** The restore did not happen: what was held for it goes, and an earlier restore's note stays. */
export function dropHeld() { drop(HELD_KEY); }

/**
 * Hold what is here now, before anything is asked.
 * @param {Record<string, string>} before @returns {boolean} may the question promise an undo?
 */
export function holdBefore(before) {
    const kept = keep(HELD_KEY, before);
    if (!kept) dropHeld();
    return kept;
}

/**
 * The write is in: the words for the next page, and the undo it holds, if any. An older note goes either way — it would
 * offer to put back what was here two restores ago.
 * @param {string} slug @param {string} line
 */
export function noteRestored(slug, line) {
    const before = read(HELD_KEY);
    dropHeld();
    drop(NOTE_KEY);
    if (!keep(NOTE_KEY, { slug, line, before })) drop(NOTE_KEY);
}

/** This member's last restore in this tab, or null. @param {string} slug @returns {RestoreNote|null} */
export function restoreNoteFor(slug) {
    const note = read(NOTE_KEY);
    return slug && note?.slug === slug && typeof note.line === 'string' ? note : null;
}

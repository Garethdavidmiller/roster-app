// @ts-check
/**
 * typed-since.js — ONE DECISION: has the person typed something NEW into a box while a write was out?
 *
 * WHY: a write's answer redraws the box it came from. When it lands after the person has typed a correction, putting
 * the written value back erases what they typed, under a "✓ Saved" that is no longer true of the box. So only a box
 * nobody has touched is redrawn.
 *
 * "New" is the caller's to say: retyping the address just saved, or emptying the box after a removal, leaves nothing
 * that is not already written, so a box changed only that way is redrawn as if untouched.
 */

/**
 * Remember what a box holds as a write starts.
 * @param {{ value: string }} box
 * @returns {(nothingNew?: (now: string) => boolean) => boolean}
 *   Call as the answer lands: true when the box holds something other than it did, and that something is news.
 */
export function watchTyping(box) {
    const atStart = box.value;
    return (nothingNew = () => false) => box.value !== atStart && !nothingNew(box.value);
}

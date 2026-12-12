// @ts-check
/**
 * typed-since.js — ONE DECISION: has the person typed something NEW into a box while a write was out?
 *
 * WHY: a write's answer redraws the box it came from. When the answer lands after the person has typed a
 * correction, putting the written value back erases what they typed — under a "✓ Saved" that is no longer true
 * of the box (an outside review, 12 Dec 2026: Settings' save, then its removal, both did it). So the box is read
 * once as the write starts, and again as the answer lands: only a box nobody has touched is redrawn.
 *
 * "New" is the caller's to say, because some changes are not news: retyping the address just saved, or
 * emptying the box after a removal, leaves nothing that is not already written. A box changed only that way is
 * redrawn as if untouched.
 *
 * The rule is pure and unit-tested (test/typed-since.test.mjs); a page only names its box and what "nothing
 * new" looks like there.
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

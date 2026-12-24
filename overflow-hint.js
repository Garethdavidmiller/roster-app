// @ts-check
/**
 * overflow-hint.js — A "SWIPE THE TABLE" LINE THAT IS TRUE: shown only while its table really scrolls sideways.
 *
 * Does NOT own: the line's words or place, or retiring it once the reader has swiped (calendar-team-view.js, its one
 *   caller). Nor whether it is a TOUCH line: `touch-only` decides that, and this only hides what that would show.
 *
 * `touch-only` alone would tell a tablet or a touch laptop, where the table fits, to swipe a table that does not move,
 * and a screen-width cut-off can only guess at a table whose width depends on its data. So the scroll box is measured,
 * as the table is drawn and whenever the box or the table changes size (a rotation, the typeface arriving).
 *
 * The line's `hidden` needs a companion `[hidden] { display: none }` rule in the page's stylesheet, because
 * `.touch-only` sets `display` and wins over the attribute.
 */

/**
 * Show `hint` only while `wrap` scrolls sideways, now and after every later change of size.
 * @param {HTMLElement|null} wrap  the table's scroll box
 * @param {HTMLElement|null} hint  the line
 * @returns {ResizeObserver|null}  the watch, for the caller to disconnect when the table goes; null when there is
 *   nothing to watch, or no ResizeObserver (it was measured once)
 */
export function watchOverflowHint(wrap, hint) {
    if (!wrap || !hint) return null;
    const fit = () => { hint.hidden = wrap.scrollWidth <= wrap.clientWidth + 1; };
    fit();
    if (typeof ResizeObserver !== 'function') return null;
    // A frame later: showing or hiding the line can resize the very box being watched, and a size change made inside an
    // observer's callback is reported as a "loop" error.
    const watch = new ResizeObserver(() => requestAnimationFrame(fit));
    watch.observe(wrap);
    const table = wrap.querySelector('table');
    if (table) watch.observe(table);
    return watch;
}

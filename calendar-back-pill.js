// @ts-check
/**
 * THE WAY BACK TO NOW — the gold pill above the Calendar's bar (owner, 21 Dec 2026).
 *
 * It replaced two controls that did one job. The bar's 📍 Today did something unlike its four neighbours (each OPENS
 * something) and sat there on every screen, the one screen where it did nothing included. Team Week View's
 * "↩ Back to this week" line said the same thing in another place, in other words. Now there is one control, in
 * one place, shown only when there is somewhere to go back to, and its words say where: "Back to this month", or
 * in Team Week View "Back to this week".
 *
 * WHAT IS ON SCREEN DECIDES, NOT WHAT WAS PRESSED. The month and the week move many ways — the arrows, a swipe,
 * the keys, the month picker, the week picker, the date turning at midnight, Team View opening on a month. Following
 * each would be that many places to forget one. Both views draw into `#calendarDisplay`, so the pill asks again
 * after every draw there (`initBackPill`), and a new way of moving needs nothing here.
 *
 * GOLD BECAUSE IT IS "NOW" — the one thing Satin's gold means (SATIN_DESIGN_LANGUAGE.md §3), the colour of today's
 * cell and today's column. It lives INSIDE the bar's `<nav>`, so it follows the bar into all three layouts (the
 * phone's bar, the computer's dock, the rail's sticky dock) and is hidden wherever the bar is (the lock card, paper).
 * Its rules are `index-loading.css` → "the way back to now".
 *
 * The T key does the same as a press (calendar-keyboard.js → `initCalendarShortcuts`), pill or no pill.
 */

/** @typedef {'month'|'week'} BackPillKind */

/** The pill's words, by what it goes back to. The ↩ is drawn beside them, hidden from a screen reader. */
export const BACK_PILL_WORDS = Object.freeze({ month: 'Back to this month', week: 'Back to this week' });

/**
 * Whether the pill shows, and what it says. Team View is asked first: it draws a first run itself, so the old 📍
 * worked there too, and so does this. Behind the month's first-run prompt the month is hidden, so there is nothing
 * to go back FROM.
 * @param {{ teamView: boolean, offThisWeek: boolean, firstRun: boolean, month: number, year: number, now: Date }} s
 *        `month` is 0-based, as the Calendar's state holds it.
 * @returns {BackPillKind|null} null hides the pill
 */
export function backPillState({ teamView, offThisWeek, firstRun, month, year, now }) {
    if (teamView) return offThisWeek ? 'week' : null;
    if (firstRun) return null;
    return (month !== now.getMonth() || year !== now.getFullYear()) ? 'month' : null;
}

/**
 * Wire the pill: show or hide it after every draw of `watch`, and act on a press.
 *
 * FOCUS NEVER DROPS TO THE PAGE. A press takes the reader to now, where the pill has nothing left to do and goes;
 * a keyboard that pressed it would otherwise be left on `<body>`. So when the pill hides while it holds focus,
 * focus moves to `fallbackFocus()` — the view's Next arrow, the control beside where the reader is.
 *
 * @param {{ pill: HTMLElement|null, watch: HTMLElement|null, state: () => BackPillKind|null,
 *           press: (kind: BackPillKind) => void, fallbackFocus: () => HTMLElement|null }} deps
 * @returns {{ refresh: () => void }} `refresh` asks again at once, for a change drawn outside `watch`
 */
export function initBackPill({ pill, watch, state, press, fallbackFocus }) {
    if (!pill || !watch) return { refresh: () => {} };
    const el = pill;   // narrowed once, for the closures below
    const word = el.querySelector('.back-pill-word');
    /** @type {BackPillKind|null} */
    let shown = null;

    function refresh() {
        const next = state();
        if (next === shown) return;
        const hadFocus = document.activeElement === el;
        shown = next;
        if (next) {
            if (word) word.textContent = BACK_PILL_WORDS[next];
            el.dataset.kind = next;
            el.hidden = false;
        } else {
            el.hidden = true;
            delete el.dataset.kind;
            if (hadFocus) giveFocusBack(Date.now());
        }
    }

    // The press redraws the view, and on the month its arrows are out of the page while the month slides in
    // (calendar-month-head.js, afterMove), so the first try can find nothing to focus. Keep owing it, a frame at a
    // time for at most a second, and only while focus is still nowhere: a reader who moved it themselves has answered.
    /** @param {number} since */
    function giveFocusBack(since) {
        const target = fallbackFocus();
        if (target?.isConnected) target.focus();
        if (target && document.activeElement === target) return;
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost && Date.now() - since < 1000) requestAnimationFrame(() => giveFocusBack(since));
    }

    new MutationObserver(refresh).observe(watch, { childList: true });
    pill.addEventListener('click', () => {
        if (shown) press(shown);
        refresh();   // the press drew now; ask before the observer does, so focus moves in the same task
    });
    refresh();
    return { refresh };
}

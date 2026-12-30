// @ts-check
/**
 * admin-week-head.js — the week heading's run-time decisions, which the markup cannot make: the hairline while it is
 * stuck, the name and "This week" kept on one line, and "Apply to multiple days at once" folded until wanted.
 * admin.html carries every element and admin.css draws each state. It writes no data, and moves the page once: to hold
 * a day under the finger when ticking it opens the panel above it (`keepTickedDay`).
 *
 * ── THE NAME AND "THIS WEEK" SHARE ONE LINE (owner decision) ──
 * A long name and its "● This week" may not fit between the arrows (a 23-letter name needs ~306px; a 412px phone
 * leaves ~286). Then the line takes the card's whole width UNDER the arrows (`sp-sub--wide`), and wraps only if even
 * that is too narrow. The NEED is measured in one line whatever the mode (`sp-measuring` unwraps it for one read), so
 * the two modes cannot flip each other: the answer never depends on the layout it chooses. It is asked again whenever
 * the name, the words, the room, the text size or a font changes; asking too often costs one measurement, never a
 * different answer.
 */
/** Wire the three, once, from admin-app.js's init(). @param {Document} [doc] */
export function initWeekHead(doc = document) {
    stickHairline(doc);
    foldBulkBar(doc.defaultView ?? window);
    keepWeekLine(doc);
}

/** The heading sticks for a manager; a hairline marks it only while stuck (admin.css → `.selectors.is-stuck`).
 *  @param {Document} doc */
function stickHairline(doc) {
    const sel = doc.querySelector('.selectors'), mark = doc.querySelector('.sp-stick-mark');
    if (!sel || !mark || typeof IntersectionObserver !== 'function') return;
    new IntersectionObserver(([e]) => sel.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(mark);
}

/**
 * MANY DAYS AT ONCE OPENS FOLDED, ON EVERY SCREEN (owner decision): open, it takes 290px of a 412px phone
 * and pushes the week's days below it. Ticking a day in the week OPENS it, that being the first of its three steps; a
 * tick never folds it. admin-week-editor.js still shows and hides the whole panel.
 * @param {Window} win
 */
export function foldBulkBar(win) {
    const bar = win.document.getElementById('bulkBar');
    const btn = win.document.getElementById('bulkBarToggle');
    if (!bar || !btn) return;
    const set = (/** @type {boolean} */ folded) => {
        bar.classList.toggle('sp-folded', folded);
        btn.setAttribute('aria-expanded', String(!folded));
    };
    set(true);
    btn.addEventListener('click', () => set(!bar.classList.contains('sp-folded')));
    win.document.addEventListener('change', e => {
        const t = /** @type {HTMLInputElement|null} */ (e.target);
        if (!t?.classList?.contains('day-cb') || !t.checked) return;
        const row = bar.classList.contains('sp-folded') ? t.closest('.day-row') : null, top = row?.getBoundingClientRect().top;
        set(false);
        if (row) keepTickedDay(win, row, /** @type {number} */ (top));
    });
}

/**
 * THE DAY JUST TICKED STAYS WHERE IT WAS PRESSED (owner, 29 Dec 2026). The panel opens ABOVE the week, so it pushed the
 * ticked day 252px down a phone, and off the foot of a 650px laptop. The page follows it by as much as it moved; then
 * `nearest` moves no further than it must to show the types that opened in it, and the root's scroll padding clears the
 * week's heading and the Unsaved bar.
 * ONE MOVEMENT, IN THE TICK'S OWN FRAME: the day's types open on the same tick, so all of it is laid out by then. It glided,
 * two frames on, and in Safari (no scroll anchoring) the days went on moving for a third of a second, under the next tick:
 * pressed on one day and let go on another, it ticked neither (28 Dec 2026).
 * @param {Window} win @param {Element} row @param {number} top where it stood when it was pressed
 */
function keepTickedDay(win, row, top) {
    if (typeof win.requestAnimationFrame !== 'function') return;
    win.requestAnimationFrame(() => {
        if (!row.isConnected) return;
        win.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
        row.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    });
}

/** Keep the name and "This week" on one line (header), now and on every change that could move it.
 *  @param {Document} doc */
function keepWeekLine(doc) {
    const nav = /** @type {HTMLElement|null} */ (doc.querySelector('.week-nav'));
    const sub = /** @type {HTMLElement|null} */ (nav?.querySelector(':scope > .sp-sub') ?? null);
    if (!nav || !sub) return;
    const fit = () => fitWeekLine(doc, nav, sub);
    fit();
    // Its own class changes are not watched, as they would wake it.
    new MutationObserver(fit).observe(nav, { childList: true, subtree: true, characterData: true });
    if (typeof ResizeObserver === 'function') {
        const sized = new ResizeObserver(fit);
        sized.observe(nav);
        const watchParts = () => { for (const c of sub.children) sized.observe(c); };
        watchParts();
        new MutationObserver(watchParts).observe(sub, { childList: true });   // the name's picker is drawn after sign-in
    }
}

/**
 * Wide when the line's one-line width will not fit between the arrows.
 * @param {Document} doc
 * @param {HTMLElement} nav @param {HTMLElement} sub
 */
function fitWeekLine(doc, nav, sub) {
    const prev = doc.getElementById('prevWeekBtn'), next = doc.getElementById('nextWeekBtn');
    if (!prev || !next || !nav.clientWidth) return;
    const win = doc.defaultView ?? window;
    nav.classList.add('sp-measuring');
    const shown = [...sub.children].filter(c => c instanceof HTMLElement && c.offsetParent !== null);
    const gap = parseFloat(win.getComputedStyle(sub).columnGap) || 0;
    const need = shown.reduce((w, c) => w + c.getBoundingClientRect().width, 0) + gap * Math.max(0, shown.length - 1);
    nav.classList.remove('sp-measuring');
    const colGap = parseFloat(win.getComputedStyle(nav).columnGap) || 0;
    const room = nav.clientWidth - prev.offsetWidth - next.offsetWidth - 2 * colGap;
    nav.classList.toggle('sp-sub--wide', need > room + 0.5);
}

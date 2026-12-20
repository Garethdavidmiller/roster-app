// @ts-check
/**
 * admin-week-head.js — what Admin's week heading does as the page lives: the hairline under it while it is stuck, the
 * name and "This week" kept on one line, and "Apply to multiple days at once" folding on a computer.
 *
 * Owns three run-time decisions the markup cannot make, each from what the screen is NOW. Since Admin's move to Satin
 * only (docs/SATIN_ONLY_PLAN.md 2.9, 15 Dec 2026) they are the page's own; until then Satin's dress made them
 * (satin-dress-admin.js, deleted). admin.html carries every element they act on; admin.css draws each state. It writes
 * no data, and moves nothing.
 *
 * ── THE NAME AND "THIS WEEK" SHARE ONE LINE (owner, 12 Dec 2026: "Other names in admin sit on the same line as this
 * week. It looks better") ──
 * Between the arrows a long name and its "● This week" did not fit (measured: a 23-letter name needs ~306px where a
 * 412px phone leaves ~286), so the line wrapped. When they will not fit there, the line takes the card's whole width
 * UNDER the arrows (`sp-sub--wide`; the arrows then stand beside the date alone), where they do. Only if even that is
 * too narrow does the line wrap (admin.css, "never squeezed"). The NEED is measured in one line whatever the mode
 * (`sp-measuring` unwraps it for one read), so the two modes cannot flip each other: the answer depends on the name,
 * the words and the room between the arrows, never on the layout it chooses. So it is asked again whenever any of
 * those can change — a rotation, the window or larger text (the heading's size), a name, the week, a font arriving
 * (the size of what is on the line) — and asking too often costs one measurement, never a different answer.
 */

/**
 * Wire the three. Once, from admin-app.js's init(): every element is in admin.html from the first paint.
 * @param {Document} [doc]
 */
export function initWeekHead(doc = document) {
    stickHairline(doc);
    foldBulkBar(doc.defaultView ?? window);
    keepWeekLine(doc);
}

/** The heading sticks for a manager; a hairline marks it only while it is stuck (admin.css → `.selectors.is-stuck`).
 *  @param {Document} doc */
function stickHairline(doc) {
    const sel = doc.querySelector('.selectors'), mark = doc.querySelector('.sp-stick-mark');
    if (!sel || !mark || typeof IntersectionObserver !== 'function') return;
    new IntersectionObserver(([e]) => sel.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(mark);
}

/**
 * MANY DAYS AT ONCE OPENS FOLDED, ON EVERY SCREEN. On a computer first (owner, 10 Dec 2026, the laptop audit: at
 * 1280×650 the panel filled most of the first screen and two days of the week showed under it — "Fold on computers");
 * then on a phone too (owner, 20 Dec 2026, the space check: open, it took 290px of the 412px reference phone's first
 * screen, and the week's days began below it). Its title is a button that folds and opens it. Ticking a day in the
 * week OPENS it — a tick is the first of its three steps, so somebody who starts there is shown the other two at once.
 * A tick never folds it. The panel's own controls are untouched — folded, they are only out of sight, and
 * admin-week-editor.js still shows and hides the whole panel as it always has.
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
        if (t?.classList?.contains('day-cb') && t.checked) set(false);
    });
}

/** Keep the name and "This week" on one line (the header says how), now and on every change that could move it.
 *  @param {Document} doc */
function keepWeekLine(doc) {
    const nav = /** @type {HTMLElement|null} */ (doc.querySelector('.week-nav'));
    const sub = /** @type {HTMLElement|null} */ (nav?.querySelector(':scope > .sp-sub') ?? null);
    if (!nav || !sub) return;
    const fit = () => fitWeekLine(doc, nav, sub);
    fit();
    // Its own class changes are not watched (they would wake it): the words, the parts and their sizes are.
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
 * Wide when the line's one-line width will not fit between the arrows. @param {Document} doc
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

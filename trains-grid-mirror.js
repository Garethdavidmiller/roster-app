// @ts-check
/**
 * trains-grid-mirror.js — the Trains grid's column heads, kept in view, and its swipe line.
 *
 * A fixed copy of the stopping-pattern grid's header row, shown while the real one has scrolled off the top
 * of the screen and the table has not: on a phone the grid is 39 rows, and a reader would be 600px below the
 * minute and destination that give a column's dots their meaning.
 *
 * ── A PICTURE OF THE HEADER, NOT A SECOND HEADER ───────────────────────────────────────────────
 * `aria-hidden`, and no pointer events: the real heads stay the only controls, so a screen reader meets one
 * header and a tap lands on the one that does something. Its cells are the real heads' visible spans, cloned
 * at the real cells' measured widths, following the grid's sideways scroll with a transform — so it is no
 * wider than the table box or the table, and cannot scroll the page (the sideways-scroll test in
 * e2e/trains.spec.js measures that).
 *
 * ── FIXED, NOT STICKY ──────────────────────────────────────────────────────────────────────────
 * `position: sticky` sticks to the nearest ancestor that clips overflow — the card (`.card { overflow: hidden
 * }`), then the table's scroll box — never the screen. So the copy is `position: fixed`, placed by measuring
 * the scroll box on every scroll and resize (one rAF a frame at most), and hidden the moment the real header
 * is back or the table has gone past. A hidden view or a collapsed card measures as nothing and shows nothing.
 *
 * ── AND THE SWIPE LINE ─────────────────────────────────────────────────────────────────────────
 * "Swipe the table sideways" shows only while the grid really scrolls (overflow-hint.js has the rule and the
 * measurements) — never by a width breakpoint, which would tell a phone on its side to swipe a grid that
 * fits. `hidden` has its companion rule in trains.css.
 *
 * Owned by trains-app.js, which calls `syncGridMirror` after every render: the copy is rebuilt from whatever
 * grid is on the page, and torn down when there is none. A render that left the grid as it was (trains-cards.js → `setHTML`
 * skips an unchanged one, so its box is the same element) keeps the copy, and only asks for it to be placed again on the
 * next frame — rebuilt, every press on the grid view cloned every head and measured the page there and then (Trains
 * audit, 15 Dec 2026).
 */
import { watchOverflowHint } from './overflow-hint.js';

/** @type {{ stick: HTMLElement, wrap: HTMLElement, onSync: () => void }|null} */
let mirror = null;

/** The swipe line's watch on the grid's box, replaced with the grid. @type {ResizeObserver|null} */
let swipeFit = null;

/**
 * How far the copy slides: the grid's sideways scroll, held to the range a scroll can really have. iOS
 * reports a `scrollLeft` OUTSIDE that range while it rubber-bands at either end, and the raw figure slid the
 * copy off the columns it names until the bounce settled (iPhone audit); clamped, it stays on the first or last column.
 * @param {number} left  the box's scrollLeft, as reported
 * @param {number} scrollWidth @param {number} clientWidth
 * @returns {number}
 */
export function sideways(left, scrollWidth, clientWidth) {
    return Math.min(Math.max(left, 0), Math.max(0, scrollWidth - clientWidth));
}

/**
 * Rebuild the mirror for the grid inside `host` — or remove it, when `host` holds no grid.
 * @param {HTMLElement|null} host   the element the grid is rendered into (#trPattern)
 */
export function syncGridMirror(host) {
    const wrap = /** @type {HTMLElement|null} */ (host?.querySelector('.tr-grid-wrap') ?? null);
    if (mirror && wrap === mirror.wrap && wrap.isConnected && mirror.stick.isConnected) { mirror.onSync(); return; }   // the same grid
    swipeFit?.disconnect();
    swipeFit = null;
    if (mirror) {
        window.removeEventListener('scroll', mirror.onSync);
        window.removeEventListener('resize', mirror.onSync);
        mirror.wrap.removeEventListener('scroll', mirror.onSync);
        mirror.stick.remove();
        mirror = null;
    }
    swipeFit = watchOverflowHint(wrap, /** @type {HTMLElement|null} */ (host?.querySelector('.tr-grid-swipe') ?? null));
    const heads = wrap ? /** @type {HTMLElement[]} */ ([...wrap.querySelectorAll('thead th')]) : [];
    if (!wrap || heads.length < 2) return;
    const stick = document.createElement('div');
    stick.className = 'tr-grid-stick';
    stick.setAttribute('aria-hidden', 'true');
    stick.hidden = true;
    const st = document.createElement('div');
    st.className = 'tr-grid-stick-st';
    st.textContent = heads[0].textContent ?? '';
    const clip = document.createElement('div');
    clip.className = 'tr-grid-stick-clip';
    const row = document.createElement('div');
    row.className = 'tr-grid-stick-row';
    for (const th of heads.slice(1)) {
        const cell = document.createElement('div');
        // The column's route (trains-routes.js) goes with it, so the copy is coloured as the head is.
        if (th.dataset.route) cell.dataset.route = th.dataset.route;
        // The head's visible spans, never its button: the mirror is not a control.
        for (const span of th.querySelectorAll('span:not(.sr-only)')) cell.appendChild(span.cloneNode(true));
        row.appendChild(cell);
    }
    clip.appendChild(row);
    stick.append(st, clip);
    wrap.before(stick);
    const cells = /** @type {HTMLElement[]} */ ([...row.children]);
    let raf = 0;
    let tall = 0;   // the copy's height once shown: hidden, it measures 0, and the test below flipped it every frame
    const place = () => {
        raf = 0;
        const table = wrap.querySelector('table'), thead = wrap.querySelector('thead');
        if (!table || !thead) { stick.hidden = true; return; }
        const t = table.getBoundingClientRect(), h = thead.getBoundingClientRect();
        // While the real header is above the screen — above the mirror's own top edge, which sits
        // under an installed iPhone's status bar (env(safe-area-inset-top), v24.96) — and the table's
        // foot is not.
        const inset = parseFloat(getComputedStyle(stick).top) || 0;
        const show = h.height > 0 && h.bottom < inset && t.bottom > inset + (stick.offsetHeight || tall || h.height) + 8;
        stick.hidden = !show;
        if (!show) return;
        tall = stick.offsetHeight || tall;
        const w = wrap.getBoundingClientRect();
        stick.style.left = `${w.left}px`;
        // As wide as the TABLE when it is narrower than its box (600–1023px, where it is not stretched across the
        // card): sized to the box, the copy ran on past the last column as a bar over nothing (Trains review, 22 Nov 2026).
        stick.style.width = `${Math.min(w.width, t.width)}px`;
        st.style.width = `${heads[0].getBoundingClientRect().width}px`;
        cells.forEach((c, i) => { c.style.width = `${heads[i + 1].getBoundingClientRect().width}px`; });
        row.style.transform = `translateX(${-sideways(wrap.scrollLeft, wrap.scrollWidth, wrap.clientWidth)}px)`;
    };
    const onSync = () => { if (!raf) raf = requestAnimationFrame(place); };
    window.addEventListener('scroll', onSync, { passive: true });
    window.addEventListener('resize', onSync);
    wrap.addEventListener('scroll', onSync, { passive: true });
    mirror = { stick, wrap, onSync };
    place();
}

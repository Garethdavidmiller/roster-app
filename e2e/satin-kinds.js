// @ts-check
/**
 * satin-kinds.js — THE ODD ONE OUT: a part drawn unlike every other of its kind, read inside a page. Each check beside this one
 * asks whether a SCREEN looks right, and an old part on a tidy screen does: the month chooser and the guides' lists passed them
 * all (owner, 27 Dec 2026: "we still didn't pick up the guides and pickers still being in an older design"). Counting every part
 * of the app by kind found these five. BLOCKING, from satin-states.spec.js, by what a part DOES and never by its class, so a new
 * one is read the day it is built:
 *   · ARROW AT ITS END — a round arrow with nowhere further to go is a ring on the paper, never a filled circle.
 *   · CHOSEN TAB — the chosen one of a track wears `--shadow-chosen` (shared.css): white paper, its lift and its fine edge.
 *   · LINK WITHOUT ITS LINE — words that act inside a sentence are underlined (SATIN §0.1, Acts); bold alone is emphasis.
 *   · TURNED › — what opens where it stands wears the drawn ⌄ (`.disclosure-arrow`); › leads somewhere else.
 *   · OLD CORNER — a painted box whose corner is not one of SATIN §4.2's: the surest sign of a part from before Satin.
 * @returns {{ found: string[], surveyed: number }} `surveyed`: controls read, so an empty screen is no pass
 */
export function oddOnesOut() {
    const shown = (/** @type {Element} */ e) => !!e.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 3;
    const name = (/** @type {Element} */ e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map(c => '.' + c).join('')}`;
    const words = (/** @type {Element} */ e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();
    const clear = (/** @type {string} */ colour) => /^transparent$|(?:,|\/)\s*0(?:\.0+)?\)$/.test(colour);
    /** @type {string[]} */ const found = [];
    let surveyed = 0;
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.boxShadow = 'var(--shadow-chosen)';
    const lift = getComputedStyle(probe).boxShadow;   // 'none' on a guide, which has no shared.css and no track
    probe.remove();
    // SATIN §4.2. 6px is the tick box's and 8px a small tile's, squares both (a tile grows with the reader's text); half its height is a pill.
    const CORNERS = [0, 7, 10, 12, 14, 24], small = 20;
    for (const e of document.body.querySelectorAll('*:not(img, svg, svg *, video, iframe, canvas, i, code)')) {
        const box = e.getBoundingClientRect();
        if (box.height <= small || box.width <= small || !shown(e)) continue;
        const cs = getComputedStyle(e);
        if (clear(cs.backgroundColor) && cs.boxShadow === 'none' && cs.backgroundImage === 'none' && parseFloat(cs.borderTopWidth) === 0) continue;
        const odd = [cs.borderTopLeftRadius, cs.borderBottomRightRadius].map(parseFloat).find(r => !CORNERS.includes(r) && !((r === 6 || r === 8) && Math.abs(box.width - box.height) < 2) && r < Math.min(box.height, box.width) / 2 - 1);
        if (odd !== undefined) found.push(`old corner ${name(e)} is ${odd}px: one of SATIN §4.2's (7, 10, 12, 14, 24, a pill)`);
    }
    for (const e of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('button, a[href], [role="button"], [role="tab"]'))) {
        if (!shown(e)) continue;
        surveyed++;
        const cs = getComputedStyle(e), box = e.getBoundingClientRect(), says = words(e);
        const ended = e.matches(':disabled, [aria-disabled="true"]');
        if (ended && /^[‹›<>←→]$/.test(says) && Math.abs(box.width - box.height) < 3) {
            if (!clear(cs.backgroundColor) || !/inset/.test(cs.boxShadow)) found.push(`arrow at its end ${name(e)} is filled: a ring and no fill (background none; inset 0 0 0 1px var(--border-light))`);
        }
        const track = e.parentElement;
        if (lift !== 'none' && track && !clear(getComputedStyle(track).backgroundColor) && e.matches('[aria-pressed="true"], [aria-selected="true"], .active, .is-active') && cs.backgroundColor === 'rgb(255, 255, 255)') {
            const peers = [...track.children].filter(c => c !== e && c.tagName === e.tagName && shown(c));
            if (peers.length && peers.every(c => clear(getComputedStyle(c).backgroundColor)) && cs.boxShadow !== lift) found.push(`chosen tab ${name(e)} “${says.slice(0, 24)}” is not its siblings' look: box-shadow var(--shadow-chosen)`);
        }
        if (e.hasAttribute('aria-expanded') && /›$/.test(says)) found.push(`turned › on ${name(e)} “${says.slice(0, 40)}”: it opens where it stands, so .disclosure-arrow`);
        // IN A SENTENCE: the words beside it, in the same box, are more than a label's.
        const beside = track ? [...track.childNodes].filter(n => n !== e && (n.nodeType === 3 || /^(SPAN|B|STRONG|EM)$/.test(n.nodeName))).map(n => n.textContent ?? '').join(' ').trim() : '';
        if (track && /^inline/.test(cs.display) && beside.split(/\s+/).length > 3 && clear(cs.backgroundColor) && cs.boxShadow === 'none' && parseFloat(cs.borderTopWidth) === 0) {
            const lined = [e, ...e.querySelectorAll('*')].some(n => /underline/.test(getComputedStyle(n).textDecorationLine));
            if (!lined) found.push(`link without its line ${name(e)} “${says.slice(0, 40)}” in “${beside.slice(0, 40)}…”`);
        }
    }
    return { found, surveyed };
}

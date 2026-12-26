// @ts-check
/**
 * satin-words.js — FAULTS IN HOW A SCREEN'S WORDS AND BOXES SIT, read inside a page (owner's screenshots, Dec 2026). satin-space.js
 * finds empty paper and satin-lone.js an over-wide act; every fault here passed both. BLOCKING, from satin-states.spec.js:
 *   · SPLIT RANGE — "04:00–" on one line and "10:59" on the next. A browser may break after an en dash: `.keep-range`, or more room.
 *   · HANGING ARROW — a line ending in "→": it points at something, and that has gone to the next line. `→\u00a0`.
 *   · CUT FIELD — a box whose value, or whose own example, is wider than the room for it.
 *   · GREY ON GREY — a quiet act whose fill is the paper's behind it, so it reads as switched off (SATIN §7.3: on a tint it takes white).
 *   · TALL OPENER — an act that only shows or hides more of its card, drawn over 36px ("Is show days quite padded?"): 30px, reaching 44
 *     (SATIN §0.1, Acts). Not a header, a row the width of its card, or a field's own list.
 * @returns {{ found: string[], surveyed: number }} `surveyed`: words, fields and acts read, so an empty screen is no pass
 */
export function wordFaults() {
    const shown = (/** @type {Element|null} */ e) => !!e?.checkVisibility?.({ visibilityProperty: true, opacityProperty: true });
    const name = (/** @type {Element} */ e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map(c => '.' + c).join('')}`;
    /** @type {string[]} */ const found = [];
    let surveyed = 0;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
    const box = (/** @type {Node} */ t, /** @type {number} */ a, /** @type {number} */ b) => { range.setStart(t, a); range.setEnd(t, b); return [...range.getClientRects()].filter(r => r.width > 0); };
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        const s = t.textContent ?? '', p = t.parentElement;
        if (!s.trim() || !p || /^(SCRIPT|STYLE|OPTION)$/.test(p.tagName) || !shown(p)) continue;
        surveyed++;
        for (const m of s.matchAll(/\d[\d:.]*[–-]\d[\d:.]*/g)) if (new Set(box(t, m.index, m.index + m[0].length).map(r => Math.round(r.top))).size > 1) found.push(`split range “${m[0]}” in ${name(p)}`);
        for (const m of s.matchAll(/→\s+(?=\S)/g)) {
            const mark = box(t, m.index, m.index + 1)[0], next = box(t, m.index + m[0].length, m.index + m[0].length + 1)[0];
            if (mark && next && next.top > mark.bottom - 2) found.push(`hanging arrow “${s.slice(Math.max(0, m.index - 24), m.index + 14).replace(/\s+/g, ' ').trim()}” in ${name(p)}`);
        }
    }
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!pen) return { found: ['no canvas to measure with'], surveyed: 0 };
    for (const f of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input:not([type=checkbox], [type=radio], [type=password], [type=file], [type=hidden], [type=range])'))) {
        if (!shown(f) || f.offsetWidth < 8) continue;   // a visually-hidden one is for a password manager
        surveyed++;
        const cs = getComputedStyle(f), say = f.value || f.placeholder;
        pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const need = pen.measureText(say).width + (parseFloat(cs.letterSpacing) || 0) * say.length, sides = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((n, k) => n + parseFloat(/** @type {any} */ (cs)[k]), 0), room = f.offsetWidth - sides;   // never clientWidth: Chromium's leaves a field's padding out
        if (need > room + 1) found.push(`cut field ${name(f)} “${say}”: ${Math.ceil(need)}px of words in ${Math.floor(room)}px`);
    }
    /** What is painted at `e`, everything under it included. @param {Element|null} e @returns {number[]} */
    const paint = e => {
        /** @type {string[]} */ const under = [];
        for (let a = e; a; a = a.parentElement) { const c = getComputedStyle(a); if (c.backgroundImage !== 'none' && !/url/.test(c.backgroundImage)) return []; under.unshift(c.backgroundColor); }
        pen.fillStyle = 'white'; pen.fillRect(0, 0, 1, 1);
        for (const c of under) { pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); }
        return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    for (const b of document.querySelectorAll('button:not(:disabled), a[class*="btn"]')) {
        const cs = getComputedStyle(b), text = (/** @type {HTMLElement} */ (b).innerText ?? '').trim();
        if (!shown(b) || !text || /^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) || cs.boxShadow !== 'none' || parseFloat(cs.borderTopWidth)) continue;
        surveyed++;
        const on = paint(b), paper = paint(b.parentElement);
        if (on.length && paper.length && Math.max(...on.map((v, i) => Math.abs(v - paper[i]))) < 12) found.push(`grey on grey ${name(b)} in ${b.parentElement ? name(b.parentElement) : ''} “${text.slice(0, 30)}”: ${on} on ${paper}`);
    }
    for (const b of document.querySelectorAll('button[aria-expanded][aria-controls]:not([aria-haspopup]), .fold > summary')) {
        const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
        if (!shown(b) || !(/** @type {HTMLElement} */ (b).innerText ?? '').trim() || /^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) || r.width > (b.parentElement?.clientWidth ?? 0) * 0.95) continue;
        surveyed++;
        const lines = new Set(b.firstChild ? (range.selectNodeContents(b), [...range.getClientRects()].filter(q => q.width > 1).map(q => Math.round(q.bottom / 12))) : []).size;
        if (r.height > 36 && r.height > parseFloat(cs.fontSize) * 1.4 * Math.max(1, lines) + 14) found.push(`tall opener ${name(b)} “${(/** @type {HTMLElement} */ (b).innerText).trim().slice(0, 30)}”: ${Math.round(r.height)}px`);
    }
    return { found, surveyed };
}

// @ts-check
/**
 * satin-lone.js — the SPACE a screen spends on nothing (SATIN_DESIGN_LANGUAGE.md §0.4 step 5), surveyed inside a page.
 * satin-space.js finds paper with NOTHING on it; this finds space spent on something that did not need it:
 *   · LONE WORD — a block of words that wraps so its last line holds one short word or a number ("…High Wycombe and 5" /
 *     "more"): a whole line, for a word. Re-word it, or hold it together (`\u00a0`). Headings and sentences in prose are
 *     included: a lone word under a heading is the same line spent.
 *   · HEAD — the page head's height, and whether its act stands on a band of its own under the name's line.
 * It reports; the caller decides (experiments/livery/states.spec.mjs prints it per state; e2e/satin-density.spec.js holds
 * each page's budget).
 * @returns {{ lone: Array<{ el: string, text: string, word: string }>, head: { height: number, actOwnBand: boolean }|null, firstScreenEnd: number }}
 */
export function loneSurvey() {
    const name = (/** @type {Element} */ e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map(c => '.' + c).join('')}`;
    /** @type {Array<{ el: string, text: string, word: string }>} */
    const lone = [];
    const seen = new Set();
    for (const el of document.querySelectorAll('main *, .sp-sheet *, .card *, [role="dialog"] *')) {
        if (seen.has(el)) continue;
        if (!(el instanceof HTMLElement) || !el.checkVisibility?.()) continue;
        const cs = getComputedStyle(el);
        if (!/^(block|list-item|flex|grid|inline-block|table-cell)$/.test(cs.display)) continue;
        // A block that holds words of its own (not only child blocks).
        const own = [...el.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim());
        if (!own) continue;
        const r = document.createRange(); r.selectNodeContents(el);
        const rects = [...r.getClientRects()].filter(b => b.width > 0.5 && b.height > 0.5);
        if (rects.length < 2) continue;
        const tops = [...new Set(rects.map(b => Math.round(b.top)))].sort((a, b) => a - b);
        // Lines: rects grouped by top within half a line.
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
        /** @type {number[]} */ const lines = [];
        for (const t of tops) if (!lines.length || t - lines[lines.length - 1] > lh * 0.5) lines.push(t);
        if (lines.length < 2) continue;
        const text = (el.innerText || '').trim();
        // No rendered words (a folded card's body keeps its boxes, but innerText reads it as not rendered): not a line spent.
        if (!text) continue;
        const words = text.split(/\s+/);
        const last = words[words.length - 1] ?? '';
        // The last line's width: one short word alone?
        const lastTop = lines[lines.length - 1];
        const lastRects = rects.filter(b => Math.round(b.top) >= lastTop - 1);
        const lastWidth = lastRects.reduce((w, b) => Math.max(w, b.right), 0) - Math.min(...lastRects.map(b => b.left));
        const elWidth = el.getBoundingClientRect().width;
        if (last.length <= 10 && lastWidth < elWidth * 0.25 && !/\s/.test(text.slice(text.lastIndexOf('\n') + 1).trim().replace(/^\S+$/, ''))) {
            lone.push({ el: name(el), text: text.slice(-48), word: last });
            for (const d of el.querySelectorAll('*')) seen.add(d);
        }
    }
    const h = document.querySelector('.sp-page-head');
    let head = null;
    if (h && h instanceof HTMLElement && h.checkVisibility?.()) {
        const title = h.querySelector('.sp-door-title, h1, h2');
        const act = h.querySelector('a, button');
        const tb = title?.getBoundingClientRect();
        head = { height: Math.round(h.getBoundingClientRect().height), actOwnBand: !!(act && tb && act.getBoundingClientRect().top >= tb.bottom - 1) };
    }
    return { lone, head, firstScreenEnd: innerHeight };
}

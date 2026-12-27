// @ts-check
/**
 * satin-lone.js — SPACE SPENT ON WHAT DID NOT NEED IT (SATIN_DESIGN_LANGUAGE.md §0.4 step 5), surveyed inside a page:
 *   · LONE WORD — a block whose last line holds one short word or a number: re-word it, or hold it together (`\u00a0`).
 *   · HEAD — the page head's height, and whether its act stands on a band of its own under the name's line.
 * It reports (experiments/livery/states.spec.mjs); e2e/satin-density.spec.js holds each page's budget.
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
        // Where the last two words were DRAWN, by their own boxes: `innerText` holds no break where a line wraps.
        /** @type {Array<{ word: string, box: DOMRect, node: Node }>} */ const words = [];
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
            if (!t.parentElement?.checkVisibility?.()) continue;
            for (const m of (t.textContent ?? '').matchAll(/[^\s]+/g)) {   // \s takes the no-break space too: a held pair is judged by the word before it
                const r = document.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length);
                const box = r.getBoundingClientRect();
                if (box.width > 1 && box.height > 1) words.push({ word: m[0], box, node: t });
            }
        }
        if (words.length < 4) continue;
        const last = words[words.length - 1], prev = words[words.length - 2];
        if (last.box.top < prev.box.bottom - 2) continue;   // side by side: not alone
        // A line that ends there on purpose (its own block, or a <br>) is a line, not a wrap.
        const between = document.createRange(); between.setStart(prev.node, 0); between.setEnd(last.node, last.node.textContent?.length ?? 0);
        const block = (/** @type {Node} */ n) => { let p = n.parentElement; while (p && /^inline/.test(getComputedStyle(p).display)) p = p.parentElement; return p; };
        if (block(prev.node) !== block(last.node) || between.cloneContents().querySelector('br')) continue;
        if (last.word.length <= 12 && last.box.width < el.getBoundingClientRect().width * 0.3) {
            lone.push({ el: name(el), text: words.slice(-7).map(w => w.word).join(' '), word: last.word });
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

/**
 * LONE ACT — a button on a band of its own inside a card, though the band above or below has room for it (owner, 20 Dec 2026).
 * A button of 60% of the row or more is `stretchedActs`' question; nothing in a card's header or a dialog's foot is reported.
 * @param {Element} [root] where to look — the whole document by default
 * @returns {Array<{ el: string, text: string, width: number, row: number }>}
 */
export function loneActs(root = document.body) {
    const name = (/** @type {Element} */ e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map(c => '.' + c).join('')}`;
    const shown = (/** @type {Element} */ e) => e instanceof HTMLElement && e.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 0;
    /** Something a reader sees: words of its own, a control, or a picture. @param {Element} e */
    const leaf = e => ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'IMG', 'SVG', 'svg', 'CANVAS'].includes(e.tagName)
        || [...e.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim());
    /** @type {Array<{ el: string, text: string, width: number, row: number }>} */
    const out = [];
    for (const b of root.querySelectorAll('.card button, .card a.btn-action, .sp-sheet button, main button')) {
        if (!shown(b) || b.closest('.card-header, .sp-page-head, .lb-overlay, nav, [role="dialog"], table, [role="group"] [role="group"]')) continue;
        const r = b.getBoundingClientRect();
        // The row it stands in: its nearest ancestor wider than it by a margin.
        let box = b.parentElement;
        while (box && box.getBoundingClientRect().width < r.width + 48) box = box.parentElement;
        if (!box) continue;
        const row = box.getBoundingClientRect().width;
        if (r.width >= row * 0.6) continue;
        const beside = [...box.querySelectorAll('*')].some(e => e !== b && !b.contains(e) && !e.contains(b) && shown(e) && leaf(e) && (() => {
            const o = e.getBoundingClientRect();
            const overlap = Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top);
            return overlap > Math.min(o.height, r.height) * 0.5;
        })());
        if (beside) continue;
        // Only where the band above or below (every line of words and control within 28px) has ROOM for it.
        const scope = b.closest('.card') ?? box.parentElement ?? box;
        const rowRight = box.getBoundingClientRect().right;
        const rects = /** @type {DOMRect[]} */ ([]);
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
            if (!(t.textContent ?? '').trim() || b.contains(t) || !t.parentElement || !shown(t.parentElement)) continue;
            const range = document.createRange();
            range.selectNodeContents(t);
            rects.push(...range.getClientRects());
        }
        for (const c of scope.querySelectorAll('button, input, select, textarea, img, svg')) if (c !== b && !b.contains(c) && shown(c)) rects.push(c.getBoundingClientRect());
        const roomBeside = (/** @type {DOMRect[]} */ band) => band.length > 0 && rowRight - Math.max(...band.map(q => q.right)) >= r.width + 8;
        const above = rects.filter(q => q.bottom <= r.top + 1 && q.bottom >= r.top - 28 && q.right > box.getBoundingClientRect().left);
        const below = rects.filter(q => q.top >= r.bottom - 1 && q.top <= r.bottom + 28 && q.right > box.getBoundingClientRect().left);
        if (roomBeside(above) || roomBeside(below)) out.push({ el: name(b), text: (/** @type {HTMLElement} */ (b).innerText || '').trim().slice(0, 40), width: Math.round(r.width), row: Math.round(row) });
    }
    return out;
}

/**
 * STRETCHED ACT — a button drawn far wider than its words (owner, 26 Dec 2026: "Buttons have a lot of padding?"). BLOCKING, from
 * satin-states.spec.js. The rule is SATIN §0.1, Acts: full width is the foot's; never an act on one thing in a list, nor a LINK.
 * NOT reported: the main act, the one stacked under it, one sharing its row, a pop-up's, one of a set, a row that opens. `surveyed`: how many were measured, so a screen with none does not read as clean.
 * @returns {{ found: Array<{ el: string, text: string, width: number, side: number }>, surveyed: number }}
 */
export function stretchedActs() {
    const DOOR = '.lb-overlay, [role="dialog"], #loginCard, #pwForceContent, .role-card, .cal-lock-card';
    const ROOM = 24;
    const shown = (/** @type {Element} */ e) => !!e.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 0;
    /** The main act's fill: dark enough for white words. @param {Element} e */
    const filled = e => {
        const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        if (!c) return false;
        // The colour it comes to: Safari still gives a button just switched on its old one while it is off the screen (27 Dec 2026).
        const el = /** @type {HTMLElement} */ (e), held = el.style.transition;
        el.style.transition = 'none';
        c.fillStyle = getComputedStyle(e).backgroundColor;
        el.style.transition = held;
        c.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
        return a > 200 && 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
    };
    const buttons = [...document.querySelectorAll('button, a[href], [role="button"]')].filter(shown);
    const main = buttons.filter(b => b.tagName !== 'A' && filled(b) || /** @type {HTMLButtonElement} */ (b).disabled);
    /** @type {Array<{ el: string, text: string, width: number, side: number }>} */ const found = [];
    let surveyed = 0;
    for (const b of buttons) {
        const r = b.getBoundingClientRect(), text = (/** @type {HTMLElement} */ (b).innerText ?? '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        /** @type {DOMRect[]} */ const words = [];
        const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
            if (!(t.textContent ?? '').trim() || !t.parentElement || t.parentElement.closest('.sr-only, .visually-hidden')) continue;
            const range = document.createRange();
            range.selectNodeContents(t);
            words.push(...[...range.getClientRects()].filter(q => q.width > 1));
        }
        for (const m of b.querySelectorAll('.disclosure-arrow, svg, img')) if (shown(m)) words.push(m.getBoundingClientRect());
        if (!words.length) continue;
        surveyed++;
        const left = Math.min(...words.map(q => q.left)) - r.left, right = r.right - Math.max(...words.map(q => q.right));
        if (Math.min(left, right) <= ROOM || Math.abs(left - right) > 12) continue;
        if (words.reduce((n, q) => n + q.width, 0) >= r.width - 2 * ROOM) continue;   // its words wrapped: one line of them would not fit, so it is no wider than they are
        if (b.matches('[role="radio"], [role="tab"]') || b.hasAttribute('aria-pressed') && (b.parentElement?.querySelectorAll('[aria-pressed]').length ?? 0) > 1) continue;
        const cs = getComputedStyle(b);
        if (/^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) && cs.boxShadow === 'none' && !parseFloat(cs.borderTopWidth)) continue;   // words that act: no box, so no padding to see
        // ONE THING IN A LIST has no foot: every act on it, navy too, is its words' width.
        let listed = false;
        for (let i = b.parentElement; i && !listed && !i.matches('.card, .content-card, .sp-sheet, main'); i = i.parentElement) {
            const item = i;
            listed = item.matches('li, details, [class*="-row"], [class*="-person"]') && [...(item.parentElement?.children ?? [])].some(o => o !== item && o.tagName === item.tagName && o.classList[0] === item.classList[0]);
        }
        if (!listed && (main.includes(b) || b.closest(DOOR))) continue;
        const across = (/** @type {DOMRect} */ o) => Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) > Math.min(o.height, r.height) * 0.5;
        const row = listed ? null : b.parentElement?.parentElement;   // its own row, never the column beside it on a computer
        if (buttons.some(o => o !== b && row?.contains(o) && !b.contains(o) && !o.contains(b) && across(o.getBoundingClientRect()))) continue;
        if (!listed && main.some(m => { const o = m.getBoundingClientRect(); return r.top >= o.bottom - 1 && r.top - o.bottom <= 16 && Math.abs(o.left - r.left) < 2 && Math.abs(o.width - r.width) < 2; })) continue;
        found.push({ el: `${b.tagName.toLowerCase()}${b.id ? '#' + b.id : ''}${[...b.classList].slice(0, 2).map(c => '.' + c).join('')}`, text: text.slice(0, 40), width: Math.round(r.width), side: Math.round(Math.min(left, right)) });
    }
    return { found, surveyed };
}

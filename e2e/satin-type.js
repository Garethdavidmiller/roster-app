// @ts-check
// THE TYPE CENSUS (owner, 10 Dec 2026: "Make sure all the fonts are audited across satin to spot issues like the last
// one" — Admin's saved changes, a 15px date and its kind in capitals, a size above the rest of the page). Run inside a
// page: every visible element that holds words of its own, with the size, weight, case and face it is drawn in, and the
// section it sits in; and, for every section, the space between its heading's words and the first words under them.
// experiments/livery/states.spec.mjs writes it per state with FONTS=1, type-audit.py reads them against §5 of the
// guide (SATIN_DESIGN_LANGUAGE.md), and e2e/satin-pages.spec.js → "the type audit" holds the card pages to it.

/** @typedef {{ el: string, in: string, size: number, weight: number, case: string, face: string, lh: string, ls: string, caps: boolean, title: number|null, text: string }} TypeRow */
/** @typedef {{ card: string, head: string, first: string, gap: number, inHead: number, below: number, last: string }} TypeGap */
/** @returns {{ text: TypeRow[], gaps: TypeGap[] }} */
export function typeCensus() {
    const name = (/** @type {Element} */ e) => {
        const id = e.id ? `#${e.id}` : '';
        const cls = [...e.classList].filter(c => !/^(open|active|is-|has-|visible)/.test(c)).slice(0, 2).map(c => `.${c}`).join('');
        return `${e.tagName.toLowerCase()}${id}${cls}`;
    };
    const where = (/** @type {Element} */ e) => {
        const sec = e.closest('section[id], .card[id], .ops-card[id], [id$="Card"], .lb-overlay[id], .sp-sheet[id], nav[id], header[id], [role="dialog"][id]');
        return sec ? name(sec) : (e.closest('main') ? 'main' : 'page');
    };
    const titleOf = (/** @type {Element} */ e) => {
        const sec = e.closest('.card, .ops-card, [id$="Card"], section');
        const h = sec?.querySelector('.card-header h2, .card-header-toggle h2, h2');
        return h && h !== e && h.checkVisibility() ? parseFloat(getComputedStyle(h).fontSize) : null;
    };
    /** @type {TypeRow[]} */
    const text = [];
    for (const e of document.querySelectorAll('body *')) {
        if (/^(SCRIPT|STYLE|SVG|PATH|NOSCRIPT|TEMPLATE|OPTION)$/.test(e.tagName)) continue;
        const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => (n.textContent ?? "").replace(/\s+/g, ' ').trim()).join(' ').trim();
        if (own.replace(/[^\p{L}\p{N}]/gu, '').length < 2) continue;
        if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const c = getComputedStyle(e);
        if (c.clip === 'rect(0px, 0px, 0px, 0px)' || (c.position === 'absolute' && r.width <= 1)) continue;
        text.push({
            el: name(e), in: where(e), size: parseFloat(c.fontSize), weight: +c.fontWeight, case: c.textTransform,
            face: c.fontFamily.split(',')[0].replace(/["']/g, '').trim(), lh: c.lineHeight, ls: c.letterSpacing,
            caps: own.length >= 4 && own === own.toUpperCase() && /[A-Z]{4}/.test(own), title: titleOf(e), text: own.slice(0, 48),
        });
    }
    // Heading → body: the section's title row, then the first visible words after it.
    /** @type {TypeGap[]} */
    const gaps = [];
    for (const head of document.querySelectorAll('.card-header, .card-header-toggle, .ops-card-header')) {
        if (!head.checkVisibility()) continue;
        const card = head.closest('.card, .ops-card, [id$="Card"], section');
        if (!card) continue;
        const words = [...head.querySelectorAll('*')].filter(x => x.checkVisibility() && [...x.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? "").trim()));
        if (!words.length) continue;
        const headBottom = Math.max(...words.map(x => x.getBoundingClientRect().bottom));
        // Where something is SEEN to start: a box's or a control's edge, else the top of its words (inside its padding).
        const seenTop = (/** @type {Element} */ x) => {
            const c = getComputedStyle(x), r = x.getBoundingClientRect();
            const boxed = (c.backgroundColor !== 'rgba(0, 0, 0, 0)' && c.backgroundColor !== 'transparent') || parseFloat(c.borderTopWidth) > 0
                || c.boxShadow !== 'none';
            if (boxed || /^(INPUT|BUTTON|SELECT|TEXTAREA|IMG|CANVAS)$/.test(x.tagName)) return r.top;
            if ([...x.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? "").trim())) return r.top + parseFloat(c.paddingTop) + parseFloat(c.borderTopWidth);
            return null;
        };
        // Seen, not only laid out: Pay's Boxing Day line waits folded at opacity 0, and its words were read as the first.
        const body = [...card.querySelectorAll('*')].filter(x => !head.contains(x) && x !== head && x.checkVisibility({ opacityProperty: true })
            && !x.closest('.sr-only, .visually-hidden') && x.getBoundingClientRect().height > 0
            && seenTop(x) !== null && /** @type {number} */ (seenTop(x)) >= headBottom - 1);
        if (!body.length) continue;
        const first = body.reduce((a, b) => (/** @type {number} */ (seenTop(b)) < /** @type {number} */ (seenTop(a)) ? b : a));
        const coll = first.closest('.card-collapsible-body');
        if (coll && !coll.classList.contains('open') && getComputedStyle(coll).display === 'none') continue;
        const hb = head.getBoundingClientRect().bottom;
        gaps.push({ card: name(card), head: name(head), first: name(first), gap: Math.round(/** @type {number} */ (seenTop(first)) - headBottom),
            inHead: Math.round(hb - headBottom), below: Math.round(/** @type {number} */ (seenTop(first)) - hb),
            last: name(words.reduce((a, b) => (b.getBoundingClientRect().bottom > a.getBoundingClientRect().bottom ? b : a))) });
    }
    return { text, gaps };
}

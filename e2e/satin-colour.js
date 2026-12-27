// @ts-check
/**
 * satin-colour.js — A MEANING SHOWN IN GREY (SATIN_DESIGN_LANGUAGE.md §3.4 rule 8), surveyed inside a page.
 *
 * WHY: every other check asks whether something is WRONG — a gap, a size, a clash — and a screen with no colour at all passes
 * them. The payslip check did: overtime, Rest Day Working and Saturdays, each with a colour of its own on the same page, all in
 * grey, and every check green (owner, 26 Dec 2026).
 *
 * WHAT IT FINDS: a kind of day or of pay standing as a label of its own ("Overtime 1.25", "Late"), in a row where nothing — a
 * fill, an edge, a word, a dot — is that kind's colour. Words inside a sentence are not a label, nor is a pop-up's or a section's own
 * title, nor what cannot be chosen, which is grey to say so (§6). It reads the paint, so a class name cannot satisfy it. Not here: Absent and Rest, which are grey by decision (§3.2).
 * @param {Record<string, string>} tokens shared.css's own (colour-census.mjs → colourTokens), so a guide is read against the app's
 * @returns {{ found: Array<{ el: string, text: string, want: string }>, surveyed: number }} `surveyed`: labels read
 */
export function greyMeanings(tokens) {
    /** Each hue, and the labels that mean it. The names are the app's own: §3.2's kinds, and Pay's rates (§6.7). @type {[string, string, RegExp][]} */
    const KINDS = [
        ['rdw', '--rdw', /^(RDW( Sun)?|Rest Day Working|Sunday Working|Boxing Day Working|Bank Holiday Overtime 3\.0)( [\d.]+×?)?$/i],
        ['ot', '--ot', /^Overtime( [\d.]+×?)?$/i],
        ['al', '--al', /^(AL|Annual Leave|Bank Holiday (Rostered|Overtime)( 1\.25)?)$/i],
        ['early', '--orange', /^(Early|Rostered Saturday|Ord Basic Pay @1\.25)$/i],
        ['late', '--blue-sky', /^Late$/i],
        ['night', '--night', /^Night$/i],
        ['spare', '--purple', /^Spare$/i],
        ['other', '--other', /^(Training|Train|Peer Training)$/i],
    ];
    /** What means nothing: navy (an action), the inks, the hairlines and the grounds. */
    const NEUTRAL = ['--primary-blue', '--text-dark', '--text-mid', '--text-light', '--border-light', '--border-mid', '--border-control', '--surface', '--surface-sunken'];
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d', { willReadFrequently: true }));
    /** @type {Map<string, number[]>} */ const had = new Map();
    /** A colour's pixel. @param {string} c @returns {number[]} */
    const read = c => {
        const known = had.get(c); if (known) return known;
        cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
        const px = [...cx.getImageData(0, 0, 1, 1).data]; had.set(c, px); return px;
    };
    // Each colour at every strength Satin mixes it with white.
    const holder = document.createElement('i'); for (const [k, v] of Object.entries(tokens)) holder.style.setProperty(k, v); holder.style.display = 'none'; document.body.append(holder);
    const strengths = (/** @type {string} */ t) => { holder.style.color = `var(${t})`; const v = getComputedStyle(holder).color;
        return [4, 6, 8, 11, 16, 22, 30, 34, 40, 46, 60, 80, 100].map(p => read(`color-mix(in oklab, ${v} ${p}%, white)`)); };
    const kinds = KINDS.map(([, token]) => [...strengths(token), ...strengths(`${token}-text`)]), nothing = [[255, 255, 255, 255], ...NEUTRAL.flatMap(strengths)];
    holder.remove();
    const nearest = (/** @type {number[][]} */ to, /** @type {number[]} */ c) => Math.min(...to.map(t => (t[0] - c[0]) ** 2 + (t[1] - c[1]) ** 2 + (t[2] - c[2]) ** 2));
    const seen = (/** @type {Element} */ e) => e instanceof HTMLElement && e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true });
    /** Every colour an element paints: its fill, its edge, its inset shadow, its words. @param {Element} e */
    const paints = e => [getComputedStyle(e), getComputedStyle(e, '::before')].flatMap(s => [s.backgroundColor, s.color,
        parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' ? s.borderTopColor : '', ...(s.boxShadow.match(/(?:rgba?|oklab|oklch|color|lab|lch)\([^)]*\)/g) ?? [])].filter(Boolean));
    /** Nearer to this kind's colour, at some strength, than to another kind's or to anything that means nothing. @param {Element} e @param {number} k */
    const wears = (e, k) => paints(e).some(c => { const px = read(c); if (px[3] < 9) return false; const d = nearest(kinds[k], px); return d < 900 && d < nearest(nothing, px) && kinds.every((other, i) => i === k || d <= nearest(other, px)); });
    /** @type {[HTMLElement, number][]} */ const labels = [];
    for (const e of document.querySelectorAll('main *, [role="dialog"] *')) {
        if (!(e instanceof HTMLElement) || !seen(e) || e.children.length || e.closest('option, select, h1, h2, h3, [class*="title"]:not(.h-title), :disabled, [aria-disabled="true"]')) continue;
        const words = (e.textContent ?? '').replace(/\s+/g, ' ').trim(), k = KINDS.findIndex(([, , re]) => re.test(words));
        if (k < 0) continue;
        // A label, not a word of a sentence: nothing else is written beside it in the same line of text.
        const beside = [...(e.parentElement?.childNodes ?? [])].some(n => n.nodeType === 3 && /[a-z]{2}/i.test(n.textContent ?? ''));
        if (!beside) labels.push([e, k]);
    }
    /** @type {Array<{ el: string, text: string, want: string }>} */ const found = [];
    for (const [e, k] of labels) {
        // Its row: as far out as holds no other kind's label.
        let row = /** @type {Element} */ (e);
        while (row.parentElement && row.parentElement !== document.body && !labels.some(([o, ok]) => ok !== k && row.parentElement?.contains(o)) && row.parentElement.getBoundingClientRect().height < 360) row = row.parentElement;
        if ([row, ...row.querySelectorAll('*')].some(x => seen(x) && wears(x, k))) continue;
        const cls = typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
        found.push({ el: `${e.tagName.toLowerCase()}${cls}`, text: (e.textContent ?? '').trim(), want: KINDS[k][0] });
    }
    return { found, surveyed: labels.length };
}

// WHAT REPEATS, WHAT IT SAYS, AND THE COLOUR IT WEARS (SATIN_DESIGN_LANGUAGE.md §0.4 step 6). Admin reads at a glance
// because everything on it that repeats wears what it means (owner, 22 Dec 2026). This lists it for any screen: every
// chip, pill, tile, row, message and button drawn on a fill or an edge of its own, with its words, and the Satin colour
// that fill, edge and ink are nearest to — so a "Saved" in grey, or a teal that is not leave, is a line in a list.
//
// Run it as `page.evaluate(colourCensus, colourTokens())`: the tokens are shared.css's, so a guide, which loads only a few of
// them, is read against the same colours as the app. Each line is `class | words | fill · edge · ink`; `summarise` drops what repeats.

import { readFileSync } from 'node:fs';

/** shared.css's own custom properties, name to value. @returns {Record<string, string>} */
export const colourTokens = () => Object.fromEntries([...readFileSync(new URL('../../shared.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));

/** @param {Record<string, string>} tokens @returns {{ cls: string, words: string, fill: string, edge: string, ink: string, inside: string }[]} */
export const colourCensus = tokens => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d', { willReadFrequently: true }));
    /** @type {Map<string, number[]>} */ const seen = new Map();
    const rgba = (/** @type {string} */ c) => { const had = seen.get(c); if (had) return had;
        cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = [...cx.getImageData(0, 0, 1, 1).data]; seen.set(c, d); return d; };
    // Satin's own colours at Satin's own strengths, resolved from this page's tokens.
    const TOKENS = { early: '--orange', earlyInk: '--orange-text', late: '--blue-sky', night: '--night', spare: '--purple', rdw: '--rdw', rdwInk: '--rdw-text', al: '--al', alInk: '--al-text',
        absent: '--absence', other: '--other', otherInk: '--other-text', shift: '--ot', green: '--green', greenInk: '--success-text', red: '--error-red', redInk: '--error-text', gold: '--accent-gold', goldInk: '--gold-text',
        navy: '--primary-blue', ink: '--text-dark', mid: '--text-mid', light: '--text-light', sunken: '--surface-sunken', paper: '--surface', hairline: '--border-light', edge: '--border-mid' };
    const holder = document.createElement('i'); for (const [k, v] of Object.entries(tokens)) holder.style.setProperty(k, v); holder.style.display = 'none'; document.body.append(holder);
    const valueOf = (/** @type {string} */ t) => { holder.style.color = `var(${t})`; return getComputedStyle(holder).color; };
    /** @type {{ name: string, c: number[] }[]} */ const near = [{ name: 'white', c: [255, 255, 255] }];
    for (const [name, token] of Object.entries(TOKENS)) {
        const v = valueOf(token);
        near.push({ name, c: rgba(v) });
        if (/^(sunken|paper|hairline|edge|ink|mid|light)$|Ink$|Mark$/.test(name)) continue;
        for (const p of [5, 10, 16, 30, 46, 66]) near.push({ name: `${name} ${p}%`, c: rgba(`color-mix(in oklab, ${v} ${p}%, white)`) });
    }
    holder.remove();
    /** @param {number[]} c */
    const nameOf = c => { if (c[3] < 8) return '—'; let best = '?', d = 1e9;
        for (const n of near) { const x = (c[0] - n.c[0]) ** 2 + (c[1] - n.c[1]) ** 2 + (c[2] - n.c[2]) ** 2; if (x < d) { d = x; best = n.name; } }
        return (d > 500 ? `${best}?` : best) + (c[3] < 247 ? ' (see-through)' : ''); };
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
        if (!(el instanceof HTMLElement) || !el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) continue;
        const r = el.getBoundingClientRect(); if (r.width < 6 || r.height < 6 || r.height > 420) continue;
        const s = getComputedStyle(el);
        const shadow = s.boxShadow.includes('inset') ? (s.boxShadow.match(/(?:rgba?|oklab|oklch|color|lab|lch)\([^)]*\)/) || [''])[0] : '';
        const edge = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && parseFloat(s.borderLeftWidth) > 0 ? s.borderTopColor : shadow;
        const fill = rgba(s.backgroundColor);
        const words = (el.innerText || el.getAttribute('aria-label') || /** @type {HTMLInputElement} */ (el).placeholder || '').trim().replace(/\s+/g, ' ');
        if (fill[3] < 8 && !edge) {   // no box of its own: only status words in a colour, or in none
            const own = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue?.trim());
            if (!own || !/not |no |can.t|couldn|fail|saved|done|missing|waiting|ready|all |none|⚠|✓|✗|error|due|left|new/i.test(words) || words.length > 90) continue;
        }
        out.push({ cls: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : ''}`,
            words: words.slice(0, 60), fill: nameOf(fill), edge: edge ? nameOf(rgba(edge)) : '—', ink: nameOf(rgba(s.color)), inside: el.closest('.lb-overlay')?.id ?? '' });
    }
    return out;
};

/** One line for each thing that repeats: the same class in the same colours is said once, with up to three of its wordings.
 *  @param {ReturnType<typeof colourCensus>} found @returns {string[]} */
export function summarise(found) {
    /** @type {Map<string, Set<string>>} */ const by = new Map();
    for (const f of found) { const k = `${f.cls.replace(/#[^.]*\d[^.]*/, '')} | ${f.fill} · ${f.edge} · ${f.ink}`; const w = by.get(k) ?? new Set(); w.add(f.words); by.set(k, w); }
    return [...by].map(([k, w]) => { const [cls, look] = k.split(' | '); return `${cls} | ${[...w].filter(Boolean).slice(0, 3).join(' / ') || '(no words)'}${w.size > 3 ? ` / +${w.size - 3}` : ''} | ${look}`; });
}

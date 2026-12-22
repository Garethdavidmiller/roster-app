// @ts-check
/**
 * satin-space.js — WHERE A SATIN SCREEN HAS PAPER WITH NOTHING ON IT (owner, 9 Dec 2026: "We need to be more careful
 * with unnecessary white padding in the app", after two screenshots of it in one day: Settings' "3 things to finish"
 * box, and the gap between the Calendar's month and its name row).
 *
 * WHY A MEASURE AND NOT A LIST OF VALUES. Both faults passed every check the pages had. Each value was on the guide's
 * lists — a 12px margin, a 6px gap, a 30px box — and the fault was only in how they ADDED UP: a box's own padding
 * plus the margins of what it held, or a row's gap plus a control's height plus the next row's margin. So this reads
 * what the reader sees, not the CSS: for every painted box on the screen (anything with a fill, an edge or an inset
 * hairline of its own), the distance from each of its edges to the nearest thing drawn inside it — a line of words, a
 * control, a picture, an inner box — and every band inside it that is empty from side to side.
 *
 * It reports; the caller decides. `e2e/satin-pages.spec.js` → "no paper with nothing on it" holds every Satin page to
 * the limits below, and `experiments/livery/states.spec.mjs` prints the whole survey for every state of every page.
 *
 *   · UNBALANCED — a box whose space above its content and below it differ by more than 6px. Words in a box sit in its
 *     middle; the "3 things to finish" box had 12 above and 26 below. (Not a box whose content touches one edge: that
 *     is a frame round rows, or a part joined to the box beside it.)
 *   · PADDED — a box under 200px tall with more than 18px above or below its content. Satin's note boxes take 10–12
 *     (SATIN_DESIGN_LANGUAGE.md §7.3); 18 is the most any of them needs with its words' own line-height.
 *   · EMPTY BAND — a band more than 30px tall, inside a box, with nothing drawn across it (§7.3: "a gap over 30px
 *     inside a section is a defect until it is explained").
 *
 * What it does not count: a control (button, field) — its height is its 44px reach, not padding; a grid's cell (a
 * Calendar day, a table cell), whose words sit at its top by design and whose height is its row's; anything off the
 * screen's width; a box with nothing drawn in it at all (a track, a swatch, a skeleton). And it does not ask a pop-up's
 * sheet, or one of a row of boxes side by side, for balanced padding (their empty bands are still found): a sheet's
 * edges are its grab handle and the gesture bar, and a row's boxes are as tall as the tallest of them.
 */

/**
 * Survey the screen as it stands.
 * @param {import('@playwright/test').Page} page
 * @param {{ root?: string }} [opts] only boxes inside this element
 * @returns {Promise<Array<{ box: string, kind: 'unbalanced'|'padded'|'empty band', detail: string, above: number, below: number }> & { surveyed: number }>}
 *   the faults found — and, on the list itself, `surveyed`: how many painted boxes had their content MEASURED. An empty
 *   list from a screen with no box on it (not drawn yet, or a `root` that is not there) reads the same as a clean one
 *   (test audit, 22 Dec 2026), so a caller that expects none says how many it expects to have been measured.
 */
export async function deadSpace(page, opts = {}) {
    const { found, surveyed } = await page.evaluate(({ root }) => {
        const vw = innerWidth;
        /** @param {Element} el */
        const shown = el => {
            // The browser's own answer first, where it has one: it knows a closed <details> hides its contents, which
            // still report boxes to getClientRects.
            if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        };
        /** @param {Element} el */
        const name = el => {
            if (el.id) return '#' + el.id;
            const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(c => !/^sp-chip-up$/.test(c)).slice(0, 2).join('.') : '';
            const parent = el.parentElement && el.parentElement.id ? `#${el.parentElement.id} > ` : '';
            return parent + el.tagName.toLowerCase() + (cls ? '.' + cls : '');
        };
        const transparent = (/** @type {string} */ c) => c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
        /** The colour actually behind an element: its own fill or the nearest painted ancestor's. @param {Element|null} el */
        const ground = el => {
            for (let e = el; e; e = e.parentElement) {
                const c = getComputedStyle(e).backgroundColor;
                if (!transparent(c)) return c;
            }
            return 'rgb(255, 255, 255)';
        };
        const CELL = 'td, th, .calendar-day, [role="gridcell"], .cal-boot-cell';
        const CONTROL = 'button, input, select, textarea, [role="button"], [role="tab"], [role="switch"], a.btn, label.toggle';
        /** Does this element draw a box of its own? @param {Element} el */
        const isBox = el => {
            if (el.matches(CONTROL) || el.closest(CONTROL) !== el && el.closest('button, [role="button"]')) return false;
            const cs = getComputedStyle(el);
            const fill = !transparent(cs.backgroundColor) && cs.backgroundColor !== ground(el.parentElement);
            const inset = /inset/.test(cs.boxShadow) && !/0px 0px 0px 0px/.test(cs.boxShadow);
            const edges = ['top', 'right', 'bottom', 'left'].filter(s => parseFloat(cs.getPropertyValue(`border-${s}-width`)) > 0 && cs.getPropertyValue(`border-${s}-style`) !== 'none').length;
            return fill || inset || edges >= 3;
        };
        /**
         * The part of a rectangle a reader can see: cut to every clipping ancestor below the box (a list folded away
         * inside a box held at no height still reports where its words would be). Null when nothing of it shows.
         * @param {{ top: number, bottom: number }} r @param {Element} from @param {Element} box
         */
        const seen = (r, from, box) => {
            let { top, bottom } = r;
            for (let a = from.parentElement; a && a !== box; a = a.parentElement) {
                const o = getComputedStyle(a).overflowY;
                if (o === 'visible') continue;
                const c = a.getBoundingClientRect();
                top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
                if (bottom - top < 1) return null;
            }
            return { top, bottom };
        };
        /** Everything drawn inside a box, as rectangles: each line of words, each control or picture, each inner box. */
        const drawn = (/** @type {Element} */ box) => {
            /** @type {Array<{ top: number, bottom: number, of: Element }>} */ const out = [];
            const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                if (n.nodeType === Node.TEXT_NODE) {
                    if (!n.textContent?.trim() || !n.parentElement || !shown(n.parentElement)) continue;
                    const range = document.createRange();
                    range.selectNodeContents(n);
                    for (const r of range.getClientRects()) {
                        const v = r.width > 0 && r.height > 0 && seen(r, /** @type {Element} */ (n.parentElement), box);
                        if (v) out.push({ ...v, of: n.parentElement });
                    }
                } else {
                    const el = /** @type {Element} */ (n);
                    if (!shown(el)) continue;
                    if (el.matches('img, svg, canvas, video, hr, ' + CONTROL) || (el !== box && isBox(el))) { const v = seen(el.getBoundingClientRect(), el, box); if (v) out.push({ ...v, of: el }); }
                    // A filled ::before or ::after is drawn too, as its element's box (a track drawn behind a row of tabs).
                    for (const pseudo of ['::before', '::after']) {
                        const ps = getComputedStyle(el, pseudo);
                        if (ps.content === 'none' || ps.content === 'normal' || ps.position === 'absolute' || ps.position === 'fixed') continue;
                        // …and so are words one draws ("● This pay period" under Pay's payslip): text is something seen.
                        const words = /^(["']).*\S.*\1$/.test(ps.content);
                        if (!words && transparent(ps.backgroundColor) && !/inset/.test(ps.boxShadow)) continue;
                        const v = seen(el.getBoundingClientRect(), el, box);
                        if (v) out.push({ ...v, of: el });
                    }
                    // A hairline drawn by an element's own top or bottom edge is drawn too: a section's divider is not
                    // empty paper, and the band either side of it is measured on its own.
                    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
                    for (const [side, y] of /** @type {const} */ ([['top', r.top], ['bottom', r.bottom]])) {
                        const w = parseFloat(cs.getPropertyValue(`border-${side}-width`));
                        const line = w > 0 && cs.getPropertyValue(`border-${side}-style`) !== 'none' && !transparent(cs.getPropertyValue(`border-${side}-color`)) && r.width > 40
                            && seen({ top: side === 'top' ? y : y - w, bottom: side === 'top' ? y + w : y }, el, box);
                        if (line) out.push({ ...line, of: el });
                    }
                }
            }
            return out;
        };
        const scope = root ? document.querySelector(root) : document.body;
        if (!scope) return { found: [], surveyed: 0 };
        /** @type {Array<{ box: string, kind: 'unbalanced'|'padded'|'empty band', detail: string, above: number, below: number }>} */
        const found = [];
        let surveyed = 0;
        for (const box of [scope, ...scope.querySelectorAll('*')]) {
            if (box === document.body || box === document.documentElement || !shown(box) || !isBox(box)) continue;
            // A grid's cell puts its date or its words at the top by design (the Calendar's day, a table's cell): its
            // space below is the row's, set by the tallest cell beside it.
            if (box.matches(CELL)) continue;
            const b = box.getBoundingClientRect();
            if (b.left < -1 || b.right > vw + 1 || b.height < 24) continue;
            const cs = getComputedStyle(box);
            const inner = { top: b.top + parseFloat(cs.borderTopWidth), bottom: b.bottom - parseFloat(cs.borderBottomWidth) };
            const rects = drawn(box).filter(r => r.bottom > inner.top && r.top < inner.bottom);
            if (!rects.length) continue;
            surveyed++;
            const top = Math.min(...rects.map(r => r.top)), bottom = Math.max(...rects.map(r => r.bottom));
            const above = Math.round(top - inner.top), below = Math.round(inner.bottom - bottom);
            const label = name(box);
            // The padding of a box is not asked of: a pop-up's own sheet (its edges are its grab handle and the phone's
            // gesture bar, one recipe for every sheet), or one of a row of boxes side by side (each is drawn as tall as
            // the tallest, so the shorter one's space below is the row's, not its own).
            const sheet = box.matches('.lb-content, [role="dialog"]');
            const rowMate = [...(box.parentElement?.children ?? [])].some(o => o !== box && shown(o) && Math.abs(o.getBoundingClientRect().top - b.top) < 2 && Math.abs(o.getBoundingClientRect().left - b.left) > 2);
            const own = b.height < 200 && !sheet && !rowMate;
            // A side its content touches is a frame round rows or a part joined to the next box, not padding.
            if (own && Math.min(above, below) > 1 && Math.abs(above - below) > 6) found.push({ box: label, kind: 'unbalanced', detail: `${above}px above, ${below}px below`, above, below });
            if (own && Math.max(above, below) > 18) found.push({ box: label, kind: 'padded', detail: `${above}px above, ${below}px below`, above, below });
            // Empty bands: sweep down the box, carrying the lowest edge drawn so far.
            const sorted = [...rects].sort((p, q) => p.top - q.top);
            let reach = sorted[0].bottom, last = sorted[0].of;
            for (const r of sorted.slice(1)) {
                if (r.top - reach > 30) found.push({ box: label, kind: 'empty band', detail: `${Math.round(r.top - reach)}px of nothing between ${name(last)} and ${name(r.of)} (y=${Math.round(reach + scrollY)})`, above, below });
                if (r.bottom >= reach) { reach = r.bottom; last = r.of; }
            }
        }
        return { found, surveyed };
    }, { root: opts.root ?? null });
    return Object.assign(found, { surveyed });
}

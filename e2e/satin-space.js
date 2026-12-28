// @ts-check
/**
 * satin-space.js — WHERE A SATIN SCREEN HAS PAPER WITH NOTHING ON IT (owner, 9 Dec 2026: "We need to be more careful
 * with unnecessary white padding in the app", after two screenshots of it in one day).
 *
 * WHY A MEASURE AND NOT A LIST OF VALUES. Both faults passed every check the pages had: each value was on the guide's
 * lists (a 12px margin, a 6px gap, a 30px box), and the fault was only in how they ADDED UP. So this reads what the
 * reader sees, not the CSS: for every painted box (a fill, an edge or an inset hairline of its own), the distance from
 * each of its edges to the nearest thing drawn inside it, and every band inside it that is empty from side to side.
 *
 * It reports; the caller decides. `e2e/satin-states.spec.js` holds EVERY state of every page to the limits below, at
 * normal and larger text; `e2e/guides.spec.js` → "no paper with nothing on it" holds the guides;
 * `experiments/livery/states.spec.mjs` prints the survey with a photograph of each.
 *
 *   · UNBALANCED — a box whose space above its content and below it differ by more than 6px ("3 things to finish" had
 *     12 above and 26 below). Not a box whose content touches one edge (a frame round rows), nor one HALF of a box drawn
 *     in two parts, the same fill edge to edge: the pair is balanced, and neither half is.
 *   · PADDED — a box under 200px tall with more than 18px above or below its content. Satin's note boxes take 10–12
 *     (SATIN_DESIGN_LANGUAGE.md §7.3); 18 is the most any of them needs with its words' own line-height.
 *   · EMPTY BAND — more than 30px, inside a box, with nothing drawn across it (§7.3): between two things, or at the head
 *     or FOOT of a tall one: Team View's stood 424px empty under CES's names (owner, 26 Dec 2026). A dimmed ground is not paper.
 *   · SECTION BREAK — beside a hairline inside a box: more than 24px of nothing over it, or more than 18 under it. §7.3
 *     gives a break 12px either side of its hairline, and 18 over it at the most (a section that never folds); each limit
 *     is the loosest of those and 6px for the leading of the words either side (body text at 1.3× stands 5px of it).
 *     And, where the caller names the section headings (`sections`), the same break on the page's own GROUND, between
 *     boxes, where the measures above never look: more than 36px from the last thing drawn to a title's words, or more
 *     than 16 from its hairline (the guides stood 50px of blank page at every heading, unseen: owner, 25 Dec 2026).
 *
 * Not counted: a control (button, field), whose height is its 44px reach; a grid's cell (a Calendar day, a table cell),
 * whose words sit at its top by design; anything off the screen's width; a box with nothing drawn in it (a track, a
 * swatch). A pop-up's sheet, and one of a row of boxes side by side, are not asked for balanced padding (their empty
 * bands are still found). What a SIBLING draws over a box counts as drawn in it.
 */

/**
 * Survey the screen as it stands.
 * @param {import('@playwright/test').Page} page
 * @param {{ root?: string, sections?: string }} [opts] `root`: only boxes inside this element. `sections`: a selector for
 *   the page's section headings, whose breaks are then measured too.
 * @returns {Promise<Array<{ box: string, kind: 'unbalanced'|'padded'|'empty band'|'section break', detail: string, above: number, below: number }> & { surveyed: number, breaks: number }>}
 *   the faults found — and, on the list itself, `surveyed`: how many painted boxes had their content MEASURED, and
 *   `breaks`: how many section breaks. An empty list from a screen with no box on it (not drawn yet, or a `root` that
 *   is not there) reads as a clean one (test audit, 22 Dec 2026), so a caller expecting none says how many were measured.
 */
export async function deadSpace(page, opts = {}) {
    const { found, surveyed, breaks } = await page.evaluate(({ root, sections }) => {
        const vw = innerWidth;
        const shown = (/** @type {Element} */ el) => {
            // The browser's own answer first: it knows a closed <details> hides its contents, which still report boxes.
            if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        };
        const name = (/** @type {Element} */ el) => {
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
         * The part of a rectangle a reader can see: cut to every clipping ancestor BELOW the box (a list folded away in
         * a box held at no height still reports where its words would be). Never one ABOVE it: the box's own words were
         * cut to a pop-up's scrolling edge while the box was not, so a tile the fold crossed read as 2px of words in 32.
         * @param {{ top: number, bottom: number }} r @param {Element} from @param {Element} box
         */
        const seen = (r, from, box) => {
            let { top, bottom } = r;
            for (let a = from === box ? null : from.parentElement; a && a !== box; a = a.parentElement) {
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
            /** @type {Array<{ top: number, bottom: number, of: Element, line?: boolean }>} */ const out = [];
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
                    // A hairline (an element's own top or bottom edge) is drawn too, and the band either side is measured.
                    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
                    for (const [side, y] of /** @type {const} */ ([['top', r.top], ['bottom', r.bottom]])) {
                        const w = parseFloat(cs.getPropertyValue(`border-${side}-width`));
                        const line = w > 0 && cs.getPropertyValue(`border-${side}-style`) !== 'none' && !transparent(cs.getPropertyValue(`border-${side}-color`)) && r.width > 40
                            && seen({ top: side === 'top' ? y : y - w, bottom: side === 'top' ? y + w : y }, el, box);
                        if (line) out.push({ ...line, of: el, line: el !== box && !isBox(el) });
                    }
                }
            }
            return out;
        };
        const OVER = 24, UNDER = 18;   // beside a hairline: SECTION BREAK, in the header
        const scope = root ? document.querySelector(root) : document.body;
        if (!scope) return { found: [], surveyed: 0, breaks: 0 };
        /** @type {Array<{ box: string, kind: 'unbalanced'|'padded'|'empty band'|'section break', detail: string, above: number, below: number }>} */
        const found = [];
        let surveyed = 0;
        for (const box of [scope, ...scope.querySelectorAll('*')]) {
            if (box === document.body || box === document.documentElement || !shown(box) || !isBox(box)) continue;
            if (box.matches(CELL)) continue;   // its space below is the row's, set by the tallest cell beside it
            const b = box.getBoundingClientRect();
            if (b.left < -1 || b.right > vw + 1 || b.height < 24) continue;
            const cs = getComputedStyle(box);
            const inner = { top: b.top + parseFloat(cs.borderTopWidth), bottom: b.bottom - parseFloat(cs.borderBottomWidth) };
            const own_ = drawn(box).filter(r => r.bottom > inner.top && r.top < inner.bottom);
            if (!own_.length) continue;
            // …and what a SIBLING draws over it: a bar pulled up into the box's foot (Operations' sign-in speeds) fills it.
            const sibs = [box.previousElementSibling, box.nextElementSibling].filter(o => o && shown(o)).map(o => /** @type {Element} */ (o));
            const laid = sibs.filter(o => o.matches('img, svg, canvas, hr, ' + CONTROL) || isBox(o)).map(o => ({ r: o.getBoundingClientRect(), of: o }))
                .filter(({ r }) => r.left >= b.left - 1 && r.right <= b.right + 1 && r.bottom > inner.top && r.top < inner.bottom).map(({ r, of }) => ({ top: r.top, bottom: r.bottom, of }));
            /** @type {Array<{ top: number, bottom: number, of: Element, line?: boolean }>} */ const rects = [...own_, ...laid];
            surveyed++;
            const top = Math.min(...rects.map(r => r.top)), bottom = Math.max(...rects.map(r => r.bottom));
            const above = Math.round(top - inner.top), below = Math.round(inner.bottom - bottom);
            const label = name(box);
            // Not asked for balanced padding (the header says why): a pop-up's sheet, one of a row of boxes, a joined half. The Huddle's sheet
            // is two boxes on its dimmed ground, so its lower one is the sheet's foot.
            const sheet = box.matches('.lb-content, [role="dialog"], #huddleViewerBody');
            const rowMate = [...(box.parentElement?.children ?? [])].some(o => o !== box && shown(o) && Math.abs(o.getBoundingClientRect().top - b.top) < 2 && Math.abs(o.getBoundingClientRect().left - b.left) > 2);
            const own = b.height < 200 && !sheet && !rowMate;
            const joined = sibs.some(o => { const r = o.getBoundingClientRect(); return (Math.abs(r.bottom - b.top) < 1.5 || Math.abs(r.top - b.bottom) < 1.5) && getComputedStyle(o).backgroundColor === cs.backgroundColor && isBox(o); });
            // A side its content touches is a frame round rows or a part joined to the next box, not padding.
            if (own && !joined && Math.min(above, below) > 1 && Math.abs(above - below) > 6) found.push({ box: label, kind: 'unbalanced', detail: `${above}px above, ${below}px below`, above, below });
            if (own && Math.max(above, below) > 18) found.push({ box: label, kind: 'padded', detail: `${above}px above, ${below}px below`, above, below });
            if (!own && !rowMate && !box.matches('.lb-overlay, #huddleViewer') && Math.max(above, below) > 30) found.push({ box: label, kind: 'empty band', detail: `${above}px of nothing at its head, ${below}px at its foot`, above, below });
            // Empty bands: sweep down the box, carrying the lowest edge drawn so far.
            const sorted = [...rects].sort((p, q) => p.top - q.top);
            let reach = sorted[0].bottom, last = sorted[0].of, lastLine = !!sorted[0].line;
            for (const r of sorted.slice(1)) {
                const gap = Math.round(r.top - reach);
                if (gap > 30) found.push({ box: label, kind: 'empty band', detail: `${gap}px of nothing between ${name(last)} and ${name(r.of)} (y=${Math.round(reach + scrollY)})`, above, below });
                else if (r.line ? gap > OVER : lastLine && gap > UNDER) found.push({ box: label, kind: 'section break', detail: `${gap}px of nothing ${r.line ? `over the hairline of ${name(r.of)}, under ${name(last)}` : `under the hairline of ${name(last)}, over ${name(r.of)}`} (y=${Math.round(reach + scrollY)})`, above, below });
                if (r.bottom >= reach) { reach = r.bottom; last = r.of; lastLine = !!r.line; }
            }
        }
        // SECTION BREAKS: from the last thing drawn above a section's title down to the title's own words. Read off
        // everything drawn in the scope, so a break on the page's ground is seen as one inside a box is. Whatever starts
        // above the words is drawn as far as it reaches (a picture BESIDE the title fills the band, so there is none);
        // a painted box the title is INSIDE (a banner, which may be a gradient) is drawn at its top edge.
        let breaks = 0;
        const all = sections ? drawn(scope) : [];
        for (const title of sections ? scope.querySelectorAll(sections) : []) {
            if (!shown(title)) continue;
            const range = document.createRange();
            range.selectNodeContents(title);
            const words = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
            if (!words.length) continue;
            const t = title.getBoundingClientRect(), cs = getComputedStyle(title), wordsTop = Math.min(...words.map(r => r.top));
            const edges = all.filter(r => !r.of.contains(title) && r.top < wordsTop - 1).map(r => Math.min(r.bottom, wordsTop));
            for (let a = title.parentElement; a && scope.contains(a); a = a.parentElement) if (isBox(a) || getComputedStyle(a).backgroundImage !== 'none') edges.push(a.getBoundingClientRect().top);
            if (!edges.length) continue;
            breaks++;
            const rule = parseFloat(cs.borderTopWidth);
            const ruled = rule > 0 && cs.borderTopStyle !== 'none' && !transparent(cs.borderTopColor);
            const whole = Math.round(wordsTop - Math.max(...edges)), under = ruled ? Math.round(wordsTop - t.top - rule) : 0;
            if (whole > 36 || under > 16) found.push({ box: name(title), kind: 'section break', detail: `${whole}px of nothing over “${(title.textContent ?? '').trim().slice(0, 28)}”${ruled ? `, ${under}px of it under the hairline` : ''} (y=${Math.round(t.top + scrollY)})`, above: whole - under, below: under });
        }
        return { found, surveyed, breaks };
    }, { root: opts.root ?? null, sections: opts.sections ?? null });
    return Object.assign(found, { surveyed, breaks });
}

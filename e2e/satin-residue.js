// @ts-check
/**
 * satin-residue.js — WHAT ON A SATIN SCREEN IS STILL DRAWN TODAY'S WAY (owner, 9 Dec 2026: "Check every single page
 * state to ensure this is a cohesive and consistent piece of work. Some elements seem still to be stuck with legacy
 * design", after the ? and the open/close arrow had gone back to today's outline and caret on every card page).
 *
 * WHY A MEASURE. Every Satin rule restyles a class it knows about. A control that no rule names keeps today's look,
 * and nothing fails: the page still works, still passes axe, and still has no dead space. So this reads the screen for
 * the marks only TODAY draws, whatever class carries them:
 *
 *   · DRAWN BOX — a box edged by a GREY CSS border on three or four sides. Satin edges a neutral thing with an inset
 *     hairline (`box-shadow: inset 0 0 0 1px`) or not at all (SATIN_DESIGN_LANGUAGE.md §4); a grey-bordered box is
 *     today's card, today's outlined button, today's chip. An edge in a colour is a Satin tile's (16% fill, 46% edge —
 *     the year card, a kind's tile), however it is drawn. Fields are exempt: `--field-border` is Satin's field (§3.3);
 *     so are the Calendar's day cells and the key's swatches, whose edge is their kind's (Rest's grey is "rest").
 *   · ACCENT STRIPE — a 3px-or-wider coloured edge down one side, today's "accent card". Satin says a state with a
 *     tile's tint, never a stripe (§3.4).
 *   · LEGACY FILL — a box filled with one of the colours only today's design uses: the cream decision fill
 *     (`--al-confirm-bg` as today defines it), the gold wash, and today's flat greys (`--bg-light`, `--bg-faint`).
 *   · LEGACY INK — words in today's amber (`--warning-amber`), which Satin replaced with the warning's orange ink.
 *   · LEGACY ACT — a button filled solid in the brand gold, today's primary act. Satin's act is navy; gold is a ring and
 *     a mark (today's date, the masthead's tile), never a button's fill. Found by the pop-up audit (9 Dec 2026): Pay's
 *     "Is this your pay data?" and its payslip actuals kept today's gold Yes and Import, which no other reading saw.
 *
 * What it does not read: a document's own content (the Huddle, a PDF — their markup is not the app's), a table cell
 * (a grid's rules are its lines), anything off the screen or invisible, and the today-only page furniture Satin hides.
 * It reports; the caller decides. `e2e/satin-pages.spec.js` holds the card pages to none, and
 * `experiments/livery/states.spec.mjs` prints the survey for every state of every page.
 */

/**
 * Survey the screen as it stands.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Array<{ box: string, kind: 'drawn box'|'accent stripe'|'legacy fill'|'legacy ink'|'legacy act', detail: string }> & { surveyed: number }>}
 *   the marks found — and, on the list itself, `surveyed`: how many boxes on the screen were READ. "Nothing found" on a
 *   page that has not drawn, or that every reading skipped, is the same empty list as a clean page (test audit, 22 Dec
 *   2026); a caller that expects none says how many it expects to have been looked at.
 */
export async function legacyResidue(page) {
    const { out, surveyed } = await page.evaluate(() => {
        const vw = innerWidth;
        // Today's colours, resolved from :root — a page may RE-POINT a token on its body (Operations points the cream
        // at the warning's tint), so the root's value is today's, and a fill that still matches it is today's.
        const probe = document.createElement('i');
        document.documentElement.append(probe);
        /** @param {string} v */
        const resolve = v => { probe.style.backgroundColor = ''; probe.style.backgroundColor = `var(${v})`; return getComputedStyle(probe).backgroundColor; };
        const rootStyle = getComputedStyle(document.documentElement);
        const legacyFills = new Map();
        for (const v of ['--al-confirm-bg', '--gold-wash-bg', '--bg-light', '--bg-faint']) {
            if (!rootStyle.getPropertyValue(v).trim()) continue;
            // Resolve against the ROOT, not the body: append to <html>, whose computed vars are today's.
            legacyFills.set(resolve(v), v);
        }
        // Only where the page defines it: an undefined token resolves to transparent, which every plain link is (the
        // guides use their own `--gold`, and read as five false "gold acts" before this guard).
        const gold = rootStyle.getPropertyValue('--accent-gold').trim() ? resolve('--accent-gold') : null;
        probe.style.backgroundColor = '';
        probe.style.color = 'var(--warning-amber)';
        const amber = getComputedStyle(probe).color;
        probe.remove();

        /** @param {Element} e */
        const name = e => {
            const id = e.id ? `#${e.id}` : '';
            const cls = typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
            return `${e.tagName.toLowerCase()}${id}${cls}`;
        };
        const FOREIGN = '#huddleViewerBody, .huddle-viewer-body, .pdf-viewer, .pdfViewer, .textLayer, .docx-body';
        // The work email's "@chilternrailways.co.uk" is the field's own other half, joined to it, so it wears the field's edge.
        // Side by side, the address and its domain are ONE field in Satin (settings.css): the row wears the field's edge.
        const FIELD = 'input, select, textarea, .fieldpick, .date-trigger, .contact-email-domain, .contact-email-row, [role="combobox"], .field-like, .calendar-day, .legend-color';
        // Any CSS colour → its sRGB channels, through a 1px canvas (the computed value may be oklch, oklab or color()).
        const cv = document.createElement('canvas'); cv.width = cv.height = 1;
        const cx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d', { willReadFrequently: true }));
        /** Is this colour a grey (no hue to speak of)? @param {string} col */
        const isGrey = col => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = col; cx.fillRect(0, 0, 1, 1);
            const [r, g, b] = cx.getImageData(0, 0, 1, 1).data; return Math.max(r, g, b) - Math.min(r, g, b) < 24; };
        /** @type {Array<{ box: string, kind: 'drawn box'|'accent stripe'|'legacy fill'|'legacy ink'|'legacy act', detail: string }>} */
        const out = [];
        let surveyed = 0;
        for (const e of document.body.querySelectorAll('*')) {
            if (!(e instanceof HTMLElement)) continue;
            if (e.closest(FOREIGN)) continue;
            if (/^(TD|TH|HR|IMG|SVG|PATH|CANVAS|IFRAME|SCRIPT|STYLE|BR|OPTION)$/.test(e.tagName)) continue;
            if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
            const r = e.getBoundingClientRect();
            if (r.width < 4 || r.height < 4 || r.right <= 0 || r.left >= vw) continue;
            surveyed++;
            const c = getComputedStyle(e);
            const sides = ['Top', 'Right', 'Bottom', 'Left'].map(s => {
                const w = parseFloat(c.getPropertyValue(`border-${s.toLowerCase()}-width`));
                const st = c.getPropertyValue(`border-${s.toLowerCase()}-style`);
                const col = c.getPropertyValue(`border-${s.toLowerCase()}-color`);
                return w >= 1 && st !== 'none' && st !== 'hidden' && !/rgba\([^)]*,\s*0\)$/.test(col) && col !== 'transparent' ? w : 0;
            });
            const drawn = sides.filter(Boolean).length;
            const edge = ['Top', 'Right', 'Bottom', 'Left'].map((sd, i) => sides[i] ? c.getPropertyValue(`border-${sd.toLowerCase()}-color`) : '').find(Boolean) || '';
            if (drawn >= 3 && !e.matches(FIELD) && isGrey(edge)) {
                out.push({ box: name(e), kind: 'drawn box', detail: `border ${sides.join('/')}px ${edge} (y=${Math.round(r.top + scrollY)})` });
            }
            const [, right, , left] = sides;
            if (drawn <= 2 && (left >= 3 || right >= 3)) {
                out.push({ box: name(e), kind: 'accent stripe', detail: `${left >= 3 ? 'left' : 'right'} ${Math.max(left, right)}px ${left >= 3 ? c.borderLeftColor : c.borderRightColor} (y=${Math.round(r.top + scrollY)})` });
            }
            const fill = legacyFills.get(c.backgroundColor);
            if (fill) out.push({ box: name(e), kind: 'legacy fill', detail: `${fill} (y=${Math.round(r.top + scrollY)})` });
            const hasOwnText = [...e.childNodes].some(n => n.nodeType === 3 && /\S/.test(n.textContent || ''));
            if (gold && c.backgroundColor === gold && e.matches('button, a, [role="button"], input[type="submit"]'))
                out.push({ box: name(e), kind: 'legacy act', detail: `--accent-gold fill (y=${Math.round(r.top + scrollY)})` });
            if (hasOwnText && c.color === amber) out.push({ box: name(e), kind: 'legacy ink', detail: `--warning-amber (y=${Math.round(r.top + scrollY)})` });
        }
        return { out, surveyed };
    });
    return Object.assign(out, { surveyed });
}

// @ts-check
/**
 * link-designer-compare.js — Compare mode for link-designer.html: view two designs — saved ones or the built-in
 * shortlisted proposals — side by side with a gold-outline diff on differing cells.
 *
 * The SINGLE SOURCE OF TRUTH for the two compare state vars (`compareMode` + `compareDesignId`): the coordinator only
 * ASKS (`isCompareMode` / `getCompareId`) or RESETS (`resetCompare`), so the two can never disagree. It reads the rest
 * of the design state READ-ONLY via injected getters and never touches the save/concurrency baseline — which is what
 * makes this a safe slice.
 */
import { escapeHtml } from './html-utils.js';
import { DAYS, DAY_SHORT, ROTATING_LINES, MIN_REST_MINUTES, classifyShift, calcCoverage, hoursFigure } from './link-designer-design.js';
import { COVER_DUTY_WORDS } from './link-designer-fatigue.js';
import { formatWindow, windowsDiffer } from './link-designer-window.js';
import { compareDesigns } from './link-designer-compare-analysis.js';
import { analyse } from './link-designer-analyse.js';
import { LIMIT_CLAIM, POLICY_SOURCE_CONFIRMED } from './link-designer-limits.js';
import { describeHours } from './link-designer-demand.js';
import { emptyPattern, isUnfilledPattern, compareCellHtml, coverCellsHtml } from './link-designer-grid-cells.js';

/**
 * What compare mode calls the ACTIVE design while it has no name yet (fresh from the generator, untitled until saved).
 * One label, read by the column header and the sticky summary strip (`link-designer-analysis.js`), so the strip names
 * the column its figures are for.
 */
export const COMPARE_ACTIVE_FALLBACK = 'Design A';
// The rotation length, IMPORTED. A local literal kept rendering the old length when the rotation changed, so compare
// mode showed rows of rest days the grid beside it did not have and no analysis counted. Never restate this number.
const TOTAL_POS = ROTATING_LINES;

/**
 * The "Compare with…" chips: every design and proposal but the one open, the one compared pressed.
 * @param {ReadonlyArray<{ id: string, name: string }>} entries  the saved designs, then the proposals
 * @param {string|null} openId  the design (or proposal) open, left out
 * @param {string|null} comparedId
 * @returns {string} HTML
 */
export function compareChipsHtml(entries, openId, comparedId) {
    return entries.filter(d => d.id !== openId).map(d => {
        const isActive = d.id === comparedId;
        return `<div class="design-chip${isActive ? ' design-chip--active' : ''}">`
            + `<button class="design-chip-name" data-id="${escapeHtml(d.id)}" type="button" aria-pressed="${isActive}">`
            + `${escapeHtml(d.name)}</button></div>`;
    }).join('');
}

/**
 * @param {object} deps
 * @param {() => Array<{id:string, name:string, patterns:Object, window?:any}>} deps.getDesigns
 * @param {() => any} deps.getActiveDesignId
 * @param {() => ({ name?: string, patterns: Record<string, any>, window?: any } | null)} deps.getDesign
 * @param {() => void} deps.renderDesignPicker
 * @param {() => void} deps.renderGrid
 * @param {() => void} deps.renderBrushBar
 * @param {() => void} deps.dearmBrush
 */
export function initLinksCompare(deps) {
    const { getDesigns, getActiveDesignId, getDesign, renderDesignPicker, renderGrid,
        renderBrushBar, dearmBrush } = deps;

    let compareMode = false;
    /** @type {any} */
    let compareDesignId = null;
    /**
     * Show only the lines where the two designs differ: a real proposal changes three or four lines, and the reader's
     * job was to find them among every other line's agreement. A VIEW, never a filter on the comparison: every strip
     * figure and the cover row still cover the whole design, and the strip says so while this is on — a count whose
     * basis you cannot see is what this app most often gets wrong.
     *
     * Session-scoped like `compareMode`, and it survives switching the compared design (a designer works through
     * several). But see `_filterActive`: it is not APPLIED when nothing differs (the grid would empty and read as a
     * failed load), nor when EVERYTHING differs (nothing to hide, and the control that turns it off is withheld,
     * leaving the strip claiming a filter nobody can see or reach).
     */
    let diffOnly = false;
    /** Which lines differ in the pair currently on screen. Set by the strip, read by the grids. */
    let _diffLines = new Set();
    /**
     * APPLIED only when it would both leave something and hide something — the same two conditions under which
     * `renderCompareFilter` offers the control, so the state and the way out cannot disagree.
     */
    const _filterActive = () => diffOnly && _diffLines.size > 0 && _diffLines.size < TOTAL_POS;

    function isCompareMode() { return compareMode; }
    function getCompareId() { return compareDesignId; }
    /** Reset compare state (called by the picker on delete/select and by the generator on apply).
     *  Does NOT re-render — the caller already re-renders the picker/grid/compare in its own flow. */
    function resetCompare() { compareMode = false; compareDesignId = null; diffOnly = false; }

    /** Toggle between single-design and compare views. */
    function toggleCompareMode() {
        const designs = getDesigns();
        if (designs.length < 2) return;
        // Disarm any brush before toggling, like every renderBrushBar caller: renderBrushBar early-returns while
        // compare is ON, so a brush left armed survived the round-trip unhighlighted and the next cell tap silently
        // PAINTED.
        dearmBrush();
        compareMode = !compareMode;
        if (compareMode && !compareDesignId) {
            compareDesignId = designs.find(d => d.id !== getActiveDesignId())?.id ?? null;
        }
        // LEAVING clears the filter; switching the compared design does not. Re-entering should show the whole picture
        // (a filter silently on hides most of a design just opened); working through several designs against one
        // baseline should not need re-ticking each time.
        if (!compareMode) { compareDesignId = null; diffOnly = false; }
        renderDesignPicker();
        renderGrid();
        renderBrushBar();
        renderCompare();
    }

    /**
     * Select the design shown in the compare column.
     * @param {any} id
     */
    function selectCompareDesign(id) {
        compareDesignId = id;
        renderDesignPicker();
        renderCompare();
    }

    /** Render (or clear) the compare grid pair. */
    function renderCompare() {
        const wrap = document.getElementById('compareGridsWrap');
        if (!wrap) return;

        const design = getDesign();
        if (!compareMode || !design || !compareDesignId) {
            wrap.classList.remove('compare-mode-active');
            return;
        }
        const other = getDesigns().find(x => x.id === compareDesignId);
        // THE COMPARED DESIGN HAS GONE (binned from another device, or passed over by Keep only the shortlist). Hiding
        // the two columns with compare mode left ON kept `body.link-designer-compare-on` hiding the main grid too — no
        // grid at all. Leave compare mode properly, as "Stop comparing" does.
        if (!other) {
            wrap.classList.remove('compare-mode-active');
            dearmBrush(); resetCompare();
            renderDesignPicker(); renderGrid(); renderBrushBar();
            return;
        }

        const headA = document.getElementById('compareHeadA');
        const headB = document.getElementById('compareHeadB');
        // THE STAFFED WINDOW MUST APPEAR HERE. Compare diffs CELLS, not windows, so two designs built to different
        // spans would look like for like — a way to make an unfair comparison look fair. Stated on both columns and
        // called out when they disagree.
        const differ = windowsDiffer(design.window, other.window);
        const head = (/** @type {Element|null} */ el, /** @type {string} */ name, /** @type {unknown} */ win) => {
            if (!el) return;
            el.innerHTML = `${escapeHtml(name)}` +
                `<span class="compare-window${differ ? ' compare-window--differs' : ''}">${escapeHtml(formatWindow(win))}</span>`;
        };
        head(headA, design.name || COMPARE_ACTIVE_FALLBACK, design.window);
        head(headB, other.name   || 'Design B', other.window);

        // ORDER IS LOAD-BEARING: the strip computes `_diffLines`, and both the filter control and
        // the grids' class read it. Rendering a grid first would apply the previous pair's answer.
        renderSummaryStrip(design, other);
        renderCompareFilter();
        renderAnalysis(design, other);
        renderCompareGrid('compareGridBodyRowsA', 'compareGridFootA', design.patterns, other.patterns);
        renderCompareGrid('compareGridBodyRowsB', 'compareGridFootB', other.patterns, design.patterns);
        wrap.classList.toggle('compare-diff-only', _filterActive());
        wrap.classList.add('compare-mode-active');
    }

    /**
     * A -> B in the figures a designer is actually choosing between. Gold outlines are a PICTURE of the difference;
     * this does the arithmetic — how many cells differ, across how many lines, then the four deciding figures.
     *
     * Every figure comes from the SAME pure function the single-design panels call, so the two views cannot report a
     * design differently. It scores nothing and picks no winner: `A -> B`, and the reader decides, as the coverage and
     * fatigue panels do.
     * @param {{ name?: string, patterns: Record<string, any>, window?: any }} a the ACTIVE design @param {{ name?: string, patterns: Record<string, any>, window?: any }} b the one being compared against
     */
    function renderSummaryStrip(a, b) {
        const el = document.getElementById('compareSummary');
        if (!el) return;
        let cells = 0;
        const lines = new Set();
        // The SAME walk the grids filter on, done once and shared — two passes could disagree about which lines differ,
        // and the strip would state a count the grid does not show.
        for (let pos = 1; pos <= TOTAL_POS; pos++) {
            const p = a.patterns[String(pos)] || emptyPattern();
            const q = b.patterns[String(pos)] || emptyPattern();
            for (const d of DAYS) {
                if ((p[d] ?? 'RD') !== (q[d] ?? 'RD')) { cells++; lines.add(pos); }
            }
        }
        const ra = analyse(a, TOTAL_POS), rb = analyse(b, TOTAL_POS);   // the panels' own reading (link-designer-analyse.js)
        const ca = ra.checks, cb = rb.checks, fa = ra.fatigue, fb = rb.fatigue, ha = ra.hours, hb = rb.hours;
        // `weeklyHours().exSunday` is DECIMAL HOURS and `hmFromHours` is the one formatter for it: a hand-rolled copy
        // here read it as MINUTES and rendered a 35-hour week as "0h 35m", live, with nothing out of range and nothing
        // thrown. Import the formatter; never restate it.
        // …and "(partial)" where the Design checks row and the summary chip say it (`complete` false: a line had no
        // readable time, so the average covers fewer lines).
        const hrs = (/** @type {{ exSunday: number|null, all?: number|null, complete: boolean }} */ h) => hoursFigure(h).text;
        // An UNCHANGED figure still renders. Showing only what moved would leave the reader unable
        // to tell "the same" from "not measured", which is this app's most repeated defect.
        const row = (/** @type {string} */ label, /** @type {unknown} */ x, /** @type {unknown} */ y) =>
            `<li><span class="compare-sum-label">${escapeHtml(label)}</span>` +
            `<span class="compare-sum-val${String(x) === String(y) ? ' compare-sum-val--same' : ''}">` +
            `${escapeHtml(String(x))} → ${escapeHtml(String(y))}</span></li>`;
        _diffLines = lines;
        el.innerHTML =
            `<p class="compare-sum-head"><strong>${cells}</strong> cell${cells === 1 ? '' : 's'} differ` +
            `${cells ? ` across <strong>${lines.size}</strong> line${lines.size === 1 ? '' : 's'}` : ''}` +
            // STATED WHILE THE FILTER IS ON, not merely implied by the button: the strip and cover row cover the WHOLE
            // design, and a reader looking at four rows would take them as the basis of the numbers beside them.
            `${_filterActive() ? ' — the figures here and the cover row below still cover all '
                + `${TOTAL_POS} lines` : ''}</p>` +
            // THE KEY: which side is which. Every row reads `A → B`, and the strip sits above both columns, so
            // without it a reader had to work out from the headers below which figure was the open design's.
            `<p class="compare-an-note compare-sum-key">${escapeHtml(a.name || COMPARE_ACTIVE_FALLBACK)} → ${escapeHtml(b.name || 'Design B')}</p>` +
            `<ul class="compare-sum-list">` +
            row('Hours a week (excl. Sunday)', hrs(ha), hrs(hb)) +
            row('Full weekends off', ca.weekendsOff, cb.weekendsOff) +
            row(`Rest under ${MIN_REST_MINUTES / 60} hours`, ca.turnarounds.length, cb.turnarounds.length) +
            row('ORR factors present', fa.present, fb.present) +
            `</ul>`;
    }

    /**
     * What the difference MEANS — cover against the service, the hard limits and the fatigue factors, for both designs.
     * The arithmetic is `compareDesigns` (pure, tested); this writes it in the strip's grammar, `label A → B`, nothing
     * scored.
     *
     * Rows with the same two readings still render, muted: "the same" must not look like "not measured". Fatigue
     * differs in FORM only — twenty-odd factors would bury the few that moved — so the unchanged are COUNTED, and any
     * present in both are NAMED, the finding a reader is likeliest to miss.
     * @param {{ name?: string, patterns: Record<string, any>, window?: any }} a the ACTIVE design @param {{ name?: string, patterns: Record<string, any>, window?: any }} b the one being compared against
     */
    function renderAnalysis(a, b) {
        const el = document.getElementById('compareAnalysis');
        if (!el) return;
        const r = compareDesigns(a, b, { lines: TOTAL_POS });
        const hh = (/** @type {number} */ h) => `${String(h).padStart(2, '0')}:00`;
        const val = (/** @type {unknown} */ x, /** @type {unknown} */ y) =>
            `<span class="compare-sum-val${String(x) === String(y) ? ' compare-sum-val--same' : ''}">` +
            `${escapeHtml(String(x))} → ${escapeHtml(String(y))}</span>`;
        // The label is TEXT, escaped here as the strip's `row` escapes its own: a helper that trusts every caller to
        // escape is one forgotten call from markup in a label. `extra` is markup.
        const row = (/** @type {string} */ label, /** @type {unknown} */ x, /** @type {unknown} */ y, extra = '') =>
            `<li><span class="compare-sum-label">${escapeHtml(label)}</span>${val(x, y)}${extra}</li>`;
        const group = (/** @type {string} */ title, /** @type {string} */ body, note = '') =>
            `<div class="compare-an-group"><h4 class="compare-an-head">${escapeHtml(title)}` +
            `${note ? ` <span class="compare-an-claim">${escapeHtml(note)}</span>` : ''}</h4>${body}</div>`;

        // ── Against the service ──
        const ua = r.service.uncovered.a, ub = r.service.uncovered.b;
        const where = [ua.hours ? `This design: ${describeHours(ua.where)}` : '',
                       ub.hours ? `Compared design: ${describeHours(ub.where)}` : '']
            .filter(Boolean).map(t => `<span class="compare-an-where">${escapeHtml(t)}</span>`).join('');
        const service = `<ul class="compare-an-list">` +
            row('Hours with trains and nobody on', ua.hours, ub.hours, where) +
            r.service.busiest.map(p => {
                // A class of several days reports its FEWEST, and says which day that is — otherwise a
                // weekday figure would be read as every weekday's.
                if (p.days === 1) return row(`On duty at the busiest hour — ${p.label} ${hh(p.hour)}`, p.a, p.b);
                const on = (/** @type {string[]} */ ds) => ds.length === p.days ? 'every weekday' : ds.map(d => DAY_SHORT[d] ?? d).join(', ');
                const which = `<span class="compare-an-where">${escapeHtml(`Fewest on: this design ${on(p.fewestOn.a)} · compared ${on(p.fewestOn.b)}`)}</span>`;
                return row(`Fewest on duty at the busiest hour — ${p.label} ${hh(p.hour)}`, p.a, p.b, which);
            }).join('') +
            `</ul>` +
            (r.windowsDiffer
                ? `<p class="compare-an-note">The two designs are staffed over different hours, and each is read against its own — so these are not like for like.</p>`
                : '');

        // ── Hard limits ──
        // The claim's strength is DERIVED, as on the Design checks card — never typed here.
        const OVER = POLICY_SOURCE_CONFIRMED ? 'over the limit' : 'over the configured limit';
        const limitVal = (/** @type {import('./link-designer-compare-analysis.js').Reading|null|undefined} */ c) => c
            ? (c.status === 'unknown' ? 'not assessable' : `${c.value}${c.status === 'breach' ? ` — ${OVER}` : ''}`)
            : '—';
        const limits = `<ul class="compare-an-list">` +
            r.limits.map(c => row(c.title, limitVal(c.a), limitVal(c.b))).join('') +
            `</ul>`;

        // ── Fatigue factors ──
        const WORD = /** @type {Record<string, string>} */ ({ present: 'present', standing: 'standing', clear: 'clear', 'n/a': 'not applicable' });
        const reading = (/** @type {{status: string, value: any}} */ x) =>
            `${WORD[x.status] ?? x.status}${x.value === undefined || x.value === null || x.value === '' ? '' : ` (${x.value})`}`;
        // The threshold and the "to confirm" flag travel with every row, as on the Design checks card.
        const factor = (/** @type {import('./link-designer-compare-analysis.js').FactorChange} */ c) => {
            const notes = [
                c.threshold !== undefined && c.threshold !== null && c.threshold !== '' ? `threshold ${c.threshold}` : '',
                c.confirm ? 'definition to confirm' : '',
            ].filter(Boolean).join(' · ');
            return `<li><span class="compare-sum-label"><span class="compare-an-code">${escapeHtml(c.code)}</span>` +
                `${escapeHtml(c.title)}</span>${val(reading(c.a), reading(c.b))}` +
                (notes ? `<span class="compare-an-where">${escapeHtml(notes)}</span>` : '') + `</li>`;
        };
        const moved = r.fatigue.changed.filter(c => c.a.status !== c.b.status);
        const shifted = r.fatigue.changed.filter(c => c.a.status === c.b.status);
        const f = r.fatigue;
        const fatigue =
            `<ul class="compare-an-list">` +
            row('Factors present', f.present.a, f.present.b) +
            (moved.length ? moved.map(factor).join('') : '') +
            `</ul>` +
            (moved.length ? '' : `<p class="compare-an-note">No factor changes its finding between the two designs.</p>`) +
            (shifted.length
                ? `<details class="compare-an-more"><summary>${shifted.length} more moved a figure without changing the finding</summary>` +
                  `<ul class="compare-an-list">${shifted.map(factor).join('')}</ul></details>`
                : '') +
            `<p class="compare-an-note">${f.presentInBoth.length
                ? `Present in both: ${f.presentInBoth.map(p => `${escapeHtml(p.code)} ${escapeHtml(p.title)}${p.confirm ? ' (definition to confirm)' : ''}`).join('; ')}. `
                : 'No factor is present in both. '}` +
            `${f.unchanged} factor${f.unchanged === 1 ? '' : 's'} read the same in both.</p>` +
            (f.hoursAreFloor
                // The Design checks card's caveat, in brief: the 55-hour figure is a cover week's WORST case, so
                // "every hours figure here is a floor" is not true of the one hours figure there is.
                ? `<p class="compare-an-note">A cover week carries no times: the runs count its days at their worst, the 55-hour figure counts each as ${COVER_DUTY_WORDS}, and a count of long duties is a floor.</p>`
                : '');

        el.innerHTML =
            group('Against the service', service) +
            group('Company limits', limits, LIMIT_CLAIM) +
            group('Fatigue factors', fatigue);
    }

    /**
     * The "only the lines that differ" control. OFFERED ONLY WHEN IT WOULD CHANGE SOMETHING — two refusals: nothing
     * differs (it would empty the grid), everything differs (it would visibly do nothing, teaching distrust). Rebuilt
     * on every render, because the count in its label moves with the pair — so a press of it, which redraws it, gives
     * focus back to its replacement.
     */
    function renderCompareFilter() {
        const box = document.getElementById('compareFilter');
        if (!box) return;
        const hiddenCount = TOTAL_POS - _diffLines.size;
        const offer = _diffLines.size > 0 && hiddenCount > 0;
        box.hidden = !offer;
        if (!offer) { box.innerHTML = ''; return; }
        const on = _filterActive();
        const hadFocus = document.activeElement?.id === 'compareDiffOnlyBtn';
        box.innerHTML =
            `<button type="button" id="compareDiffOnlyBtn" class="btn-set compare-filter-btn" ` +
            `aria-pressed="${on}">${on
                ? `Showing the ${_diffLines.size} line${_diffLines.size === 1 ? '' : 's'} that differ`
                : `Show only the ${_diffLines.size} line${_diffLines.size === 1 ? '' : 's'} that differ`}` +
            `</button>` +
            `<span class="compare-filter-note">${on
                ? `${hiddenCount} identical line${hiddenCount === 1 ? '' : 's'} hidden`
                : ''}</span>`;
        const btn = document.getElementById('compareDiffOnlyBtn');
        btn?.addEventListener('click', () => {
            diffOnly = !diffOnly;
            renderCompare();
        });
        if (hadFocus) btn?.focus();
    }

    /**
     * Keep the two columns on the same day. Each column is its own `overflow-x` area (two 560px-minimum tables cannot
     * share a 1000px card), so scrolling one to Saturday would leave the other on Sunday and the gold outlines out of
     * line. Wired ONCE, at init: both wrappers are static markup.
     *
     * The guard is a flag, not a diff of positions: assigning `scrollLeft` fires the other's `scroll`, which would
     * assign back, and on a sub-pixel difference the two can volley indefinitely. Cleared on the next frame, so a
     * genuine user scroll is not swallowed.
     *
     * **AN ECHO THAT CHANGES NOTHING MUST NOT ARM THE GUARD**: arming it for an echo holds the sync shut for a frame
     * and silently drops a real scroll of the other column landing then. So decide there is work BEFORE claiming the
     * guard — that ORDER is the point. (Not the cause of a past WebKit red: that spec fired synthetic scrolls no
     * browser produces; the order stands on its own unit tests.)
     */
    function initScrollSync() {
        const cols = /** @type {HTMLElement[]} */ (
            Array.from(document.querySelectorAll('.compare-grid-scroll')));
        if (cols.length !== 2) return;
        let syncing = false;
        cols.forEach((from, i) => {
            from.addEventListener('scroll', () => {
                if (syncing) return;
                const to = cols[1 - i];
                if (to.scrollLeft === from.scrollLeft) return;   // an echo: nothing to do, nothing to guard
                syncing = true;
                to.scrollLeft = from.scrollLeft;
                requestAnimationFrame(() => { syncing = false; });
            }, { passive: true });
        });
    }
    initScrollSync();

    /**
     * Render a read-only compare grid into tbodyId/tfootId; cells that differ from otherPatterns get .cell-diff.
     * @param {string} tbodyId
     * @param {string} tfootId
     * @param {Record<string, any>} patterns  a design's, position → day → shift
     * @param {Record<string, any>} otherPatterns
     */
    function renderCompareGrid(tbodyId, tfootId, patterns, otherPatterns) {
        const tbody = document.getElementById(tbodyId);
        const tfoot = document.getElementById(tfootId);
        if (!tbody) return;

        const rows = [];
        for (let pos = 1; pos <= TOTAL_POS; pos++) {
            const posStr   = String(pos);
            const p        = patterns[posStr] || emptyPattern();
            const op       = otherPatterns[posStr] || emptyPattern();
            // MARKED, not omitted: the row is always rendered and CSS hides it, so the markup stays a complete picture
            // of the design — keeping `Ctrl+F`, print and a screenshot honest.
            const same     = DAYS.every(d => (p[d] ?? 'RD') === (op[d] ?? 'RD'));
            const rowClass = `${isUnfilledPattern(p) ? 'row-unfilled' : ''}${same ? ' row-same' : ''}`.trim();

            // A SPAN, NOT A BUTTON: these cells cannot be operated, and as buttons they announced hundreds of dead
            // controls. Named as the editable grid's are ("RD, rest day"), through `role="img"` (link-designer-grid-cells.js rule 2).
            const dayCells = DAYS.map(d => compareCellHtml(posStr, d, p[d] ?? 'RD', (p[d] ?? 'RD') !== (op[d] ?? 'RD'), classifyShift)).join('');

            rows.push(`<tr class="${rowClass}" data-pos="${posStr}"><td class="pos-num">${posStr}</td>${dayCells}</tr>`);
        }
        tbody.innerHTML = rows.join('');

        if (tfoot) {
            tfoot.innerHTML = `<tr><td class="col-pos cov-foot-label">Cover</td>${coverCellsHtml(/** @type {any} */ (calcCoverage(patterns)))}</tr>`;
        }
    }

    return { toggleCompareMode, selectCompareDesign, renderCompare, isCompareMode, getCompareId, resetCompare };
}

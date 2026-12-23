// @ts-check
/**
 * link-designer-generate.js — the link GENERATOR for link-designer.html: per-shift staffing targets in, a
 * whole rotation out, or a refusal that names why. Pure: no DOM, no Firebase.
 *
 * Owns: `generateLink` (and `generatePatterns`), the two constructions, the waves (`groupIntoWaves`,
 * `WAVE_SPAN_MINUTES`), the contract gate's arithmetic (`targetExSundayMinutes`) and the rest repair
 * (`repairShortRest`).
 * Does NOT own: shift reading, `restBetween`, the rotation length or any constant — link-designer-design.js.
 * The e2e routes that rewrite `MIN_REST_MINUTES` and `SPARE_WORKED_DAYS` rewrite THAT file, so never copy a
 * constant here. Line ORDER is link-designer-adjacency.js's.
 * Tested by link-designer-design.test.mjs, link-designer-contract.test.mjs (the refusals),
 * link-designer-adjacency.test.mjs and link-designer-default-targets.test.mjs.
 *
 * Rules that must survive an edit:
 * WAVES by start time (within `WAVE_SPAN_MINUTES`, the FF19 threshold), each a contiguous block of lines a
 * line never leaves. A wave too small to fund a line is **merged into its nearer neighbour**, and a lap is
 * **spread across the week, never front-loaded** — else the link is unfair. The rotating fallback
 * **refuses** (`no-rest`) when strides cannot fund a lap. Interleaving waves here is a WON'T-DO (tried and
 * reverted): the generator owns the SHAPE, `link-designer-adjacency.js` the ORDER; a test fails if it
 * returns. **A LATE wave is walked latest first**, so a week rotates forward, never backward (FF17); an early
 * wave keeps earliest first, or it runs seven early starts in a row (the note at `plans`).
 * **`generateLink` REFUSES targets that do not pay the contracted week EXACTLY** (`short-hours`,
 * `over-hours`), checked on the TARGETS, which no arrangement can rescue. A surplus commits the rotation to
 * undeclared overtime. Read the note at the check before adding a tolerance.
 */

import { DAYS, ROTATING_LINES, MIN_REST_MINUTES, CONTRACTED_HOURS_PER_WEEK,
         startMinutes, endMinutesAbs, dayClass, restBetween, classifyShift } from './link-designer-design.js';

/**
 * Auto-generate the rotating link from per-shift staffing targets: a list of slots, each with its time and
 * per-day-class headcount, because the real roster staffs the day in WAVES (opens ~06:20, morning build,
 * middles, afternoons, closes to midnight).
 *
 * TWO CONSTRUCTIONS: settled weeks first, the rotating window only when targets cannot be met that way. Which
 * ran is REPORTED, never silent.
 *
 * ── 1. SETTLED WEEKS (default) ── The real roster hands out WEEKS (within-week start spread 3h44 against the
 * rotating window's 7h58; FF19 6 against 29). Group slots into WAVES (within `WAVE_SPAN_MINUTES`, FF19's 2h
 * threshold), give each a contiguous BLOCK of lines sized by its duty, and slide a window within it — so a
 * line's time moves within its wave, never 06:20 to 15:25. Waves, not exact times: the seed has about as many
 * distinct times as working lines, and grouping by the FF19 threshold leaves only movement FF19 does not
 * count.
 *
 * ── 2. ROTATING WINDOW (fallback) ── Lines round a wheel; each day a window of consecutive lines is on duty
 * and slides forward, one lap per week, latest starts at the front. Positions are read mod `working`, so
 * every line wraps once a week — a late-to-early step — so each day's stride is capped at `working − (next
 * day's total)` (every wrapping line rests next day), the lap shared in proportion. If the caps cannot make a
 * full lap the generator REFUSES (`fail('no-rest')`).
 *
 * Daily targets are met EXACTLY by both constructions.
 *
 * SPARE IS A WHOLE WEEK (owner): `spareLines` whole lines reserved and spread round the wheel, the rotation
 * built over the rest; every day shows exactly `spareLines` on standby, as the real roster does.
 *
 * SUNDAY IS NOT CONTRACTED, and the generator does NOT model that (owner decision): `sun` is just a third
 * day class. For fatigue an hour is an hour; but a Sunday target met is a plan, not a commitment, and an
 * unworked Sunday is the DEFAULT, which is why `link-designer-adjacency.js` splits days-off from
 * contracted-days-given. A spare week's four days come from Mon–Sat; a Sunday RDW is on top.
 * @param {Object} opts
 * @param {Array<{time:string, weekday:number, sat:number, sun:number}>} opts.slots
 *   - one entry per distinct shift time, with target headcounts per day class
 * @param {number} [opts.spareLines=0] - how many WHOLE lines are spare weeks
 * @param {number} [opts.lines=ROTATING_LINES]
 * @param {boolean} [opts.requireContract=true] - see `generateLink`; leave it alone outside the
 *   construction tests
 * @returns {Object|null} patterns for "1".."lines", or null if invalid / any day-class total
 *   exceeds the working lines / the targets cannot pay the contracted week
 */
export function generatePatterns(opts) {
    return generateLink(opts).patterns;
}

/** Slots whose starts sit within this span are one WAVE — the same threshold FF19 uses, so the
 *  movement a settled week still allows is by definition movement FF19 does not count. */
export const WAVE_SPAN_MINUTES = 2 * 60;

const TARGET_CLASSES = ['weekday', 'sat', 'sun'];
/** How many days of the week carry each day class — the weight a class has in a week's duty total. */
const CLASS_DAYS = /** @type {Record<string, number>} */ ({ weekday: 5, sat: 1, sun: 1 });

/**
 * The ex-Sunday duty a TARGET TABLE asks for, in minutes per week of rotation. Sunday counts are read and deliberately
 * discarded: Sunday is not contracted, so folded in, a link paying people short would look compliant by rostering more
 * Sundays (why `weeklyHours` excludes them). Minutes, because the comparison is an equality: `working x 35h` and every
 * duty are whole minutes, and rounding to hours first turns "exactly 35" into "about 35".
 * @param {Array<Record<string, any>>} slots
 * @returns {number|null} null when a slot carries a time that cannot be read
 */
export function targetExSundayMinutes(slots) {
    let total = 0;
    for (const s of slots || []) {
        const m = slotExSundayMinutes(s);
        if (m === null) return null;
        total += m;
    }
    return total;
}

/**
 * ONE slot's share of `targetExSundayMinutes`: its duty length times its Monday–Saturday headcount, each day class
 * weighted by how many days carry it. The card's verdict (`assessTargetHours`) sums this rather than a copy of the
 * weights, so card and gate cannot weigh a class differently.
 * @param {Record<string, any>} s
 * @returns {number|null} null when the slot's time cannot be read
 */
export function slotExSundayMinutes(s) {
    const a = startMinutes(s.time), b = endMinutesAbs(s.time);
    if (a === null || b === null) return null;
    return (b - a) * (CLASS_DAYS.weekday * (s.weekday ?? 0) + CLASS_DAYS.sat * (s.sat ?? 0));
}

/**
 * Group slots into waves: each wave holds every slot starting within `span` of its earliest.
 * Pure and deterministic; slots are read in start-time order, so the wave list is stable.
 * @param {Array<{time:string, weekday:number, sat:number, sun:number}>} slots
 * @param {number} [span]
 * @returns {Array<Array<any>>}
 */
export function groupIntoWaves(slots, span = WAVE_SPAN_MINUTES) {
    const sorted = [...(slots || [])]
        .filter(s => s && startMinutes(s.time) !== null)
        .sort((a, b) => /** @type {number} */ (startMinutes(a.time)) - /** @type {number} */ (startMinutes(b.time)));
    /** @type {Array<Array<any>>} */
    const waves = [];
    for (const s of sorted) {
        const cur = waves[waves.length - 1];
        const from = cur ? /** @type {number} */ (startMinutes(cur[0].time)) : 0;
        if (cur && /** @type {number} */ (startMinutes(s.time)) - from <= span) cur.push(s);
        else waves.push([s]);
    }
    return waves;
}

/** Total headcount a group of slots needs on one day class. */
const classTotal = (/** @type {Array<any>} */ group, /** @type {string} */ cls) =>
    group.reduce((a, s) => a + (s[cls] ?? 0), 0);

/** Duties a group of slots generates in a week — the size of the block it has to be given. */
const waveDuty = (/** @type {Array<any>} */ group) =>
    TARGET_CLASSES.reduce((a, c) => a + CLASS_DAYS[c] * classTotal(group, c), 0);

/** The widest a wave has to be to hold its busiest day — the floor on its block. */
const waveNeed = (/** @type {Array<any>} */ group) =>
    Math.max(...TARGET_CLASSES.map(c => classTotal(group, c)));

/**
 * Merge any wave too small to fund its lines into the nearer neighbour in time. Deterministic; terminates
 * (each pass removes one). Measured: a wave of only the two 08:30 weekend slots gave one line two days a
 * week. Merging can widen a wave past the FF19 threshold — the right way round: the panel then reports it.
 * @param {Array<Array<any>>} waves
 * @param {number} working
 */
function mergeUnfundedWaves(waves, working) {
    let cur = waves.map(w => w.slice());
    for (let guard = 0; cur.length > 1 && guard < waves.length; guard++) {
        const total = cur.reduce((a, w) => a + waveDuty(w), 0);
        if (!total) break;
        const short = cur.findIndex(w => working * waveDuty(w) / total < waveNeed(w));
        if (short < 0) break;
        // Nearest neighbour by the gap between the two waves' adjoining start times.
        const gapBefore = short > 0
            ? /** @type {number} */ (startMinutes(cur[short][0].time)) - /** @type {number} */ (startMinutes(cur[short - 1][cur[short - 1].length - 1].time))
            : Infinity;
        const gapAfter = short < cur.length - 1
            ? /** @type {number} */ (startMinutes(cur[short + 1][0].time)) - /** @type {number} */ (startMinutes(cur[short][cur[short].length - 1].time))
            : Infinity;
        const into = gapBefore <= gapAfter ? short - 1 : short + 1;
        const merged = into < short ? [...cur[into], ...cur[short]] : [...cur[short], ...cur[into]];
        cur = cur.filter((_, i) => i !== short && i !== into);
        cur.splice(Math.min(into, short), 0, merged);
    }
    return cur;
}

/**
 * Share the working lines between the waves, in proportion to the duty each carries. The second constraint decides
 * feasibility: a wave's block can never be smaller than its busiest day, or the window would be wider than the block it
 * slides in. Largest-remainder for the proportional part, then deficient waves are raised to that floor and the surplus
 * taken from whoever has most slack — deterministic throughout.
 * @param {Array<Array<any>>} waves
 * @param {number} working
 * @returns {number[]|null} lines per wave, or null when the floors cannot fit
 */
function allocateWaveLines(waves, working) {
    const need = waves.map(waveNeed);
    const duties = waves.map(waveDuty);
    const totalDuty = duties.reduce((a, b) => a + b, 0);
    if (totalDuty === 0) return null;

    const raw = duties.map(d => working * d / totalDuty);
    const out = raw.map(Math.floor);
    let left = working - out.reduce((a, b) => a + b, 0);
    const byRemainder = raw
        .map((v, i) => ({ frac: v - Math.floor(v), i }))
        .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (let k = 0; left > 0; k++, left--) out[byRemainder[k % byRemainder.length].i]++;

    for (let i = 0; i < out.length; i++) if (out[i] < need[i]) out[i] = need[i];
    let over = out.reduce((a, b) => a + b, 0) - working;
    while (over > 0) {
        let best = -1, slack = 0;
        for (let i = 0; i < out.length; i++) {
            const s = out[i] - need[i];
            if (s > slack) { slack = s; best = i; }
        }
        if (best < 0) return null;          // every wave is already at its floor — infeasible
        out[best]--; over--;
    }
    return out.some(n => n <= 0) ? null : out;
}

/**
 * Window starts for a block of `n` lines: strides sum to `n`, one lap per week, the movement spread ACROSS the seven
 * days rather than front-loaded. `base + (i < rem)` is quietly unfair for a small block (n = 3 → [1,1,1,0,0,0,0]: the
 * window sits still Wednesday to Saturday and one line works two days a week); `floor((i+1)·n/7) − floor(i·n/7)` gives
 * [0,0,1,0,1,0,1], four days each instead of 6/4/2.
 */
function evenStarts(/** @type {number} */ n) {
    /** @type {number[]} */ const starts = [];
    for (let i = 0; i < 7; i++) starts.push(Math.floor(i * n / 7));
    return starts;
}

/**
 * Window starts for the ROTATING fallback, capped so a wrapping line always rests the next day. A position is read mod
 * `working`, so every line wraps from the front (latest) to the back (earliest) once a week — a late-to-early step
 * unless the next day's window has already closed behind it, i.e. `stride ≤ working − nextTotal`. Distributed in
 * proportion to those caps. Null when the caps cannot fund a full lap: no phasing can then avoid the step, and refusing
 * beats shipping it.
 * @param {number} working
 * @param {number[]} totals - duties on each day, in DAYS order
 * @returns {number[]|null}
 */
function cappedStarts(working, totals) {
    const cap = totals.map((_, i) => Math.max(0, working - totals[(i + 1) % 7]));
    const capSum = cap.reduce((a, b) => a + b, 0);
    if (capSum < working) return null;

    const raw = cap.map(c => working * c / capSum);
    const stride = raw.map(Math.floor);
    let left = working - stride.reduce((a, b) => a + b, 0);
    const byRemainder = raw
        .map((v, i) => ({ frac: v - Math.floor(v), i }))
        .sort((a, b) => b.frac - a.frac || a.i - b.i);
    // Only ever hand a spare unit to a day still under its cap; capSum ≥ working guarantees one exists.
    for (let guard = 0; left > 0 && guard < 7 * working; guard++) {
        const { i } = byRemainder[guard % 7];
        if (stride[i] < cap[i]) { stride[i]++; left--; }
    }
    if (left > 0) return null;

    /** @type {number[]} */ const starts = [];
    let acc = 0;
    for (let i = 0; i < 7; i++) { starts.push(acc); acc += stride[i]; }
    return starts;
}

/**
 * THE WAVES ARE DEALT IN CONTIGUOUS BLOCKS; INTERLEAVING HERE WAS TRIED AND REVERTED. Read this before
 * "fixing" it again. Contiguous blocks give 11 weeks of mornings then 11 of afternoons (owner: "a bit
 * excessive and would be unpopular"), and interleaving does cut that — but measured on the seed:
 *                          raw block   raw short turnarounds   with every switch on
 *   interleaved here            2               2              block 3 · 95min · 8 weekends · 5 long
 *   contiguous (kept)          11               0              block 3 · 95min · 8 weekends · 7 long
 * Alternating puts a late 23:55 Saturday beside a morning 06:20 Sunday, and traps the reorder in a worse
 * optimum. The ORDER belongs to `link-designer-adjacency.js`, whose default `variety` objective keeps blocks
 * short (and must exist anyway, as `gentle` pulls the other way).
 */

/** Which rows are spare weeks — spread evenly around the wheel so no one gets two cover weeks
 *  back to back. (The real roster's 1/7/12/17 of 20 is roughly, not exactly, even.) */
function spareRowSet(/** @type {number} */ spareLines, /** @type {number} */ lines) {
    const rows = new Set();
    for (let i = 0; i < spareLines; i++) rows.add(Math.round((i * lines) / spareLines) + 1);
    return rows;
}

/**
 * Walk the `lines` rows, filling spare weeks with SPARE and handing every other row to `dayValue`,
 * which is given the row's index within the working rotation.
 * @param {number} lines
 * @param {Set<any>} spareRows
 * @param {(wIndex:number, dayIndex:number, day:string) => string} dayValue
 */
function layOutRows(lines, spareRows, dayValue) {
    /** @type {Record<string, any>} */
    const patterns = {};
    let wIndex = 0;
    for (let row = 1; row <= lines; row++) {
        /** @type {Record<string, any>} */
        const p = {};
        if (spareRows.has(row)) {
            for (const d of DAYS) p[d] = 'SPARE';
            patterns[String(row)] = p;
            continue;
        }
        DAYS.forEach((d, i) => { p[d] = dayValue(wIndex, i, d); });
        patterns[String(row)] = p;
        wIndex++;
    }
    return patterns;
}

/** Pick the slot a position lands on, walking `group` in order against that day class's targets. */
function slotAt(/** @type {Array<any>} */ group, /** @type {string} */ cls, /** @type {number} */ pos) {
    let cum = 0;
    for (const seg of group) {
        const n = seg[cls] ?? 0;
        if (pos < cum + n) return seg.time;
        cum += n;
    }
    return 'RD';
}

/**
 * Repair every turnaround shorter than the minimum rest by SWAPPING TWO LINES' DUTIES ON ONE DAY.
 * A minimum rest is a GATE, not a finding (owner decision: an 11h45 gap "would never be allowed by
 * Chiltern"). A swap within one day column changes nothing anybody asked for — headcounts, targets, contract
 * and heat map are untouched; only WHO works WHICH duty moves.
 * Timed↔timed swaps first (days worked unchanged); timed↔rest only if none fixes it (a line's week shifts by
 * a day). SPARE lines are never touched — a duty swapped in would make a cover week a working week. A swap is
 * accepted only if all four adjacencies it affects end at or above the minimum, or the breach just walks to
 * another line.
 * @param {Record<string, any>} patterns  MUTATED in place — the caller owns a fresh object
 * @param {number} lines
 * @param {number} [minRest]
 * @returns {{repaired: number, remaining: Array<{line:number, day:string, rest:number}>}}
 */
export function repairShortRest(patterns, lines = ROTATING_LINES, minRest = MIN_REST_MINUTES) {
    const at = (/** @type {number} */ w, /** @type {string} */ d) => patterns[String(w)]?.[d] ?? 'RD';
    const set = (/** @type {number} */ w, /** @type {string} */ d, /** @type {string} */ v) => {
        if (patterns[String(w)]) patterns[String(w)][d] = v;
    };
    /** A whole-week cover line — never a candidate, in either direction. */
    const isSpareLine = (/** @type {number} */ w) => DAYS.every(d => at(w, d) === 'SPARE');
    /** The cell BEFORE (w, d) in the rotation: the previous day, wrapping to the previous line. */
    const prevOf = (/** @type {number} */ w, /** @type {string} */ d) => {
        const i = DAYS.indexOf(d);
        return i > 0 ? { w, d: DAYS[i - 1] } : { w: ((w - 2 + lines) % lines) + 1, d: DAYS[6] };
    };
    const nextOf = (/** @type {number} */ w, /** @type {string} */ d) => {
        const i = DAYS.indexOf(d);
        return i < 6 ? { w, d: DAYS[i + 1] } : { w: (w % lines) + 1, d: DAYS[0] };
    };
    /** Is the rest either side of this cell acceptable? */
    const okAround = (/** @type {number} */ w, /** @type {string} */ d) => {
        const p = prevOf(w, d), n = nextOf(w, d);
        const before = restBetween(at(p.w, p.d), at(w, d));
        const after  = restBetween(at(w, d), at(n.w, n.d));
        return (before === null || before >= minRest) && (after === null || after >= minRest);
    };

    const breaches = () => {
        const out = [];
        for (let w = 1; w <= lines; w++) {
            for (const d of DAYS) {
                const n = nextOf(w, d);
                const rest = restBetween(at(w, d), at(n.w, n.d));
                if (rest !== null && rest < minRest) out.push({ line: n.w, day: n.d, rest });
            }
        }
        return out;
    };

    let repaired = 0;
    // Bounded by the cell count: each pass either fixes one breach or stops. A swap can in
    // principle re-open an earlier one, so the loop re-measures from scratch rather than walking a
    // stale list — and the guard is what makes "cannot repair" a decision instead of a hang.
    for (let guard = 0; guard < lines * DAYS.length; guard++) {
        const bad = breaches();
        if (!bad.length) break;
        let done = false;
        // Either duty of the pair can move: the LATER first; the EARLIER only if no swap of it works.
        for (const { w, d } of [{ w: bad[0].line, d: bad[0].day }, prevOf(bad[0].line, bad[0].day)]) {
            // `isSpareLine(w)` cannot fire today — both cells of a breach are timed, so neither is on a cover line —
            // and is kept as belt and braces: a cover week's day must never move, whatever reaches this loop.
            if (done || isSpareLine(w)) continue;
            const mine = at(w, d);
            // Timed partners first (both lines keep their days-worked), then rest days.
            for (const wantTimed of [true, false]) {
                for (let u = 1; u <= lines && !done; u++) {
                    if (u === w || isSpareLine(u)) continue;
                    const theirs = at(u, d);
                    if (theirs === mine) continue;
                    const theirsTimed = startMinutes(theirs) !== null;
                    if (theirsTimed !== wantTimed) continue;
                    set(w, d, theirs); set(u, d, mine);
                    if (okAround(w, d) && okAround(u, d)) { done = true; repaired++; }
                    else { set(w, d, mine); set(u, d, theirs); }
                }
                if (done) break;
            }
        }
        if (!done) break;                             // no swap fixes it — the caller refuses
    }
    return { repaired, remaining: breaches() };
}

/**
 * Generate a link, reporting WHICH construction produced it (they look different, so the designer must be
 * told). `generatePatterns` is the thin patterns-only wrapper the construction tests use.
 * @param {Object} opts
 * @param {Array<{time:string, weekday:number, sat:number, sun:number}>} opts.slots
 * @param {number} [opts.spareLines=0]
 * @param {number} [opts.lines=ROTATING_LINES]
 * @param {boolean} [opts.settled=true] false forces the rotating fallback (for comparison)
 * @param {boolean} [opts.requireContract=true] refuse targets that do not pay the contracted week EXACTLY. `false` is for construction fixtures only
 * @param {boolean} [opts.requireRest=true] refuse a design that cannot give everyone the minimum rest between turns. The SAME kind of opt-out as `requireContract` and for the same callers: construction fixtures describe a rotation SHAPE, and several deliberately staff every line every day, which no arrangement can rest. Never passed by the app - `link-designer-contract.test.mjs` fails if it ever is.
 * @returns {{patterns: Object|null, mode: 'settled'|'rotating'|null, waves: number,
 *            reason: string|null, askedMinutes?: number, needMinutes?: number, working?: number,
 *            shortRest?: number, shortRestCount?: number}}
 *   The extra fields accompany a REFUSAL and nothing else. `askedMinutes`/`needMinutes`/`working`
 *   belong to `short-hours` and `over-hours`, `shortRest`/`shortRestCount` to `short-rest`: the gap
 *   is the whole actionable content of those refusals.
 */
export function generateLink({ slots, spareLines = 0, lines = ROTATING_LINES, settled = true,
                               requireContract = true, requireRest = true }) {
    const fail = (/** @type {string} */ reason) => ({ patterns: null, mode: null, waves: 0, reason });

    if (!Array.isArray(slots) || slots.length === 0) return fail('no-slots');
    if (!Number.isInteger(spareLines) || spareLines < 0 || spareLines >= lines) return fail('bad-spare-lines');

    const working = lines - spareLines;
    /** @type {Record<string, number>} */
    const totalFor = {};
    for (const cls of TARGET_CLASSES) {
        let total = 0;
        for (const s of /** @type {Array<Record<string, any>>} */ (slots)) {
            const n = s[cls] ?? 0;
            if (!Number.isInteger(n) || n < 0) return fail('bad-target');
            if (startMinutes(s.time) === null) return fail('bad-time');
            total += n;
        }
        // The spare lines cannot carry a timed duty, so the targets have to fit
        // in what is left. Checked against `working`, not `lines`.
        if (total > working) return fail('over-capacity');
        totalFor[cls] = total;
    }

    // ── THE CONTRACT IS A CONSTRAINT ON THE TARGETS, NOT A REPORT ON THE RESULT ── Owner decision: a
    // generated link averages exactly the contracted week ex-Sunday, or is not produced. BOTH DIRECTIONS
    // (owner): an equality, not a floor; the two refusals share arithmetic and differ only in the verb.
    // ⚠️ AN EQUALITY OVER WHOLE DUTIES IS NOT ALWAYS SATISFIABLE, and that is not a defect to tolerance away:
    // the refusal names the gap both ways so the designer can lengthen, shorten or add/remove a cover week; a
    // tolerance would hide a design a few hours out. MINUTES, compared exactly.
    // THE OPT-OUT IS NOT A BACK DOOR: `requireContract` defaults ON; the page's caller,
    // `link-designer-build-button.js`, never passes it (`link-designer-contract.test.mjs` fails if it does). Only
    // the CONSTRUCTION tests pass `false`, whose fixtures describe a shape, not a week's work.
    if (requireContract) {
        const askedMin = targetExSundayMinutes(/** @type {any} */ (slots));
        if (askedMin === null) return fail('bad-time');
        const needMin = working * CONTRACTED_HOURS_PER_WEEK * 60;
        if (askedMin !== needMin) {
            const reason = askedMin < needMin ? 'short-hours' : 'over-hours';
            return { ...fail(reason), askedMinutes: askedMin, needMinutes: needMin, working };
        }
    }

    const spareRows = spareRowSet(spareLines, lines);
    // A slot nobody works on any day is dropped before grouping — it would otherwise claim a wave,
    // and a wave with no duty has no lines to give it.
    const used = slots.filter(s => TARGET_CLASSES.reduce((a, c) => a + (/** @type {any} */ (s)[c] ?? 0), 0) > 0);
    const waves = mergeUnfundedWaves(groupIntoWaves(used), working);

    if (settled && waves.length) {
        const alloc = allocateWaveLines(waves, working);
        if (alloc) {
            // Each wave owns a contiguous block of the working rotation, and slides its own window
            // inside it. A line therefore never leaves its wave, which is what makes the week settled.
            // THE DIRECTION OF A WEEK. `pos` FALLS day by day (`idx − starts[i]`), so a group walked
            // earliest first steps a line to EARLIER starts through its week: ORR's backward rotation (FF17), on
            // every default build (23 backward steps against 8 forward, as built). A LATE wave is therefore walked
            // latest first, so its weeks rotate forward, as the fallback's already do. Measured on the default
            // table, every switch on, the first four presses: FF17 gone every time, no hard-limit breach, the
            // 55-hour worst case no higher. Reversing EVERY wave was measured and is worse: an early wave walked
            // latest first gives 7 early starts in a row (FF15) and FF8b 10. Pinned by
            // link-designer-default-targets.test.mjs.
            /** @type {Array<{group:Array<any>, n:number, starts:number[]}>} */
            const plans = waves.map((w, i) => ({
                group: classifyShift(w[0].time) === 'late' ? [...w].reverse() : w,
                n: alloc[i], starts: evenStarts(alloc[i]),
            }));
            /** @type {Array<[number, number]>} */
            const owner = [];
            plans.forEach((plan, wi) => { for (let k = 0; k < plan.n; k++) owner.push([wi, k]); });

            const patterns = layOutRows(lines, spareRows, (wIndex, i, d) => {
                const [wi, idx] = owner[wIndex];
                const plan = plans[wi];
                const pos = ((idx - plan.starts[i]) % plan.n + plan.n) % plan.n;
                return slotAt(plan.group, dayClass(d), pos);
            });
            return _restChecked(patterns, 'settled', waves.length, lines, requireRest);
        }
    }

    // Fallback: the original rotating window, with the rest-feasible stride caps.
    const totals = DAYS.map(d => totalFor[dayClass(d)]);
    const starts = cappedStarts(working, totals);
    if (!starts) return fail('no-rest');

    // Front-to-back window order: latest start first, earliest last, so a person's position moves
    // front-ward through their week and their shifts progress earliest → latest.
    const sorted = [.../** @type {Array<Record<string, any>>} */ (slots)]
        .sort((a, b) => /** @type {number} */ (startMinutes(b.time)) - /** @type {number} */ (startMinutes(a.time)));

    const patterns = layOutRows(lines, spareRows, (wIndex, i, d) => {
        const pos = ((wIndex - starts[i]) % working + working) % working;
        return slotAt(sorted, dayClass(d), pos);
    });
    return _restChecked(patterns, 'rotating', waves.length, lines, requireRest);
}

/**
 * The last gate before a design leaves the generator: no turnaround under the minimum rest. It REPAIRS first and
 * refuses only if it cannot (invariant 4); the refusal names the shortest remaining gap — the whole actionable content,
 * as the fix is always a shift time.
 * @param {Record<string, any>} patterns @param {'settled'|'rotating'} mode
 * @param {number} waves @param {number} lines @param {boolean} requireRest
 */
function _restChecked(patterns, mode, waves, lines, requireRest) {
    // The REPAIR runs either way — a shape fixture is no reason to hand back a turnaround that could
    // have been swapped out. Only the REFUSAL is opt-out-able.
    const { remaining } = repairShortRest(patterns, lines);
    if (requireRest && remaining.length) {
        const worst = remaining.reduce((a, b) => (b.rest < a.rest ? b : a));
        return {
            patterns: null, mode: null, waves: 0, reason: 'short-rest',
            shortRest: worst.rest, shortRestCount: remaining.length,
        };
    }
    return { patterns, mode, waves, reason: null };
}


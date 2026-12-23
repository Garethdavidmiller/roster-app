// @ts-check
/**
 * link-designer-fatigue.js — the ORR good-practice FATIGUE FACTORS, assessed against a link design.
 *
 * Source: ORR, *Good practice guidelines — Fatigue Factors*, December 2021 —
 * `orr.gov.uk/sites/default/files/2021-12/good-practice-guidelines-fatigue-factors.pdf`. **TWENTY-FIVE rows** in six
 * families: time of day (3), duty length (4), recovery time (3), intervals between duties (3), cumulative (8),
 * circadian phase shift (4). Twenty are numbered FF1 to FF20; the rest are FF8b and four rows the sheet attributes to
 * MRSF. The count was read off the source — a disagreement between two counts is settled there, never by changing
 * whichever is easier. Two MRSF rows are not interchangeable:
 *
 *   · **"More than 7 consecutive 8h shifts"** — the tightest consecutive-working rule on the page, most likely to bite
 *   a link of roughly eight-hour duties (FF11 allows 13 shifts between 48h breaks; this allows 7).
 *   · **"More than 6 consecutive night or early shifts in a permanent pattern"** — not applicable to a link, a rotating
 *   pattern by construction, and rendered saying so. FF15 is its rotating counterpart, at 4.
 *
 * ── A COVER WEEK IS AN UNKNOWN, NOT A NO ────────────────────────────────────────────────────────
 *
 * A plain run scan ENDS a run at a spare day (no times), so it would tick a run whose worst case is over the
 * threshold. FF10, FF15 and the 8h rule use `runLengthsWhere` (link-designer-design.js) —
 * `workedRunLengths`'s spare-week budget with the question as a parameter. Two boundaries keep it honest rather than
 * merely louder:
 *
 *   · **four, never seven.** Counting a whole cover week fuses the blocks either side (the live roster would read 15
 *   against a true 9).
 *   · **extend, never create** (`requireMatch`): otherwise FF10 reports a run made entirely of unknowns on a design
 *   with no duty over twelve hours.
 *
 * Where the worst case and the certain figure differ, the row says both: a number the reader cannot take apart is
 * either over-trusted or discounted.
 *
 * WHAT THIS MODULE DELIBERATELY DOES NOT DO.
 *
 * 1. **It reports factors PRESENT. It does not pass or fail a design.** The ORR: these "are not prescriptive limits,
 *    but the more a working pattern features these fatigue factors, the greater the likely need to assess and control
 *    potential fatigue risks". Red/green would misrepresent the guidance; the ORR's escalation (justify, minimise,
 *    assess the residual risk) is a human process this module feeds.
 *
 * 2. **The greatest risk is FALSE ASSURANCE**, not a missing rule: a design showing no findings read as approved is
 *    worse than no tool. So every rule reports its status explicitly — CLEAR and NOT APPLICABLE included. Silence must
 *    never be the same shape as compliance.
 *
 * 3. **Unavoidable factors are STANDING characteristics, not findings.** Every 06:20 duty is an FF2 early start,
 *    describing the operation rather than the proposal; flagging half the rotation on every design is how a check gets
 *    ignored, so it is counted and marked `standing`.
 *
 * 4. **A rule whose reading is not ORR's own is marked `confirm: true`** so the UI says so. The owner checked MRSF's
 *    7×8h, FF17, FF18 and FF19 against ORR's Managing rail staff fatigue (Aug 2024); only FF19 keeps it
 *    — its reading is the owner's and more lenient than ORR's wording (see the row).
 *
 * Hours caveat: SPARE days carry no times, so they add nothing to a count of long duties or to the fixed-duty hours.
 * `hoursAreFloor` says whether a design has a spare day at all, so the UI does not imply precision — nor deny it to a
 * design whose figures are exact. The 55-hour VERDICT is not taken on that floor but on a cover week's worst case
 * (`worstHoursInAny7Days`), and the row states both.
 */

import { DAYS, DAY_LONG, ROTATING_LINES, startMinutes, dutyMinutes, runDesignChecks, MIN_REST_MINUTES, worstCaseWorkedRun, runLengthsWhere, SPARE_WORKED_DAYS, spareDrawsOnFour, isRest, CONTRACTED_HOURS_PER_WEEK, hmFromHours } from './link-designer-design.js';
// FF18 is about what happens BETWEEN lines, so it needs the adjacency maths. Direction is fatigue →
// adjacency → design: no cycle (asserted by import-graph.test.mjs).
import { scoreOrder, GENTLE_THRESHOLD_MINUTES } from './link-designer-adjacency.js';
import { normaliseWindow, windowMinutes } from './link-designer-window.js';

/** A duty counts as an FF2 "early shift" when it starts in this window (inclusive of 05:00). */
const EARLY_FROM = 5 * 60;
const EARLY_TO   = 7 * 60;      // exclusive — 07:00 itself is not an early start

/**
 * Minutes as `"6h 25m"` or `"4h 08m"` — FF13's shortest rest and FF18's week-to-week step, through
 * `hmFromHours`, the workspace's one hours-and-minutes formatter.
 * @param {number} mins
 * @returns {string}
 */
function _hm(mins) {
    return hmFromHours(Math.round(mins) / 60);
}

// The rest predicate lives in link-designer-design.js, re-exported here; link-designer-adjacency.js reads the same one.
export { isRest };
/** @param {unknown} s */
function isWorked(s) { return !isRest(s); }

/**
 * Duty length in minutes, or null when the value carries no times (RD / SPARE / unparseable). An end at or before the
 * start has run past midnight and gains 24h — `endMinutesAbs` in link-designer-design.js, the ONE place that rule lives
 * (ignoring it gives a NEGATIVE length).
 * @param {unknown} shift
 */
// Lives in link-designer-design.js beside `endMinutesAbs`, re-exported here: a second copy is precisely the
// failure `endMinutesAbs` was extracted to end.
export { dutyMinutes };

/** Does this duty start in the FF2 early window? @param {unknown} shift */
export function isEarlyStart(shift) {
    const st = startMinutes(shift);
    return st !== null && st >= EARLY_FROM && st < EARLY_TO;
}

/** Does this duty start before 05:00 (FF3 "very early")? @param {unknown} shift */
export function isVeryEarlyStart(shift) {
    const st = startMinutes(shift);
    return st !== null && st < EARLY_FROM;
}

/**
 * Does this duty cover any part of 00:00–05:00 (FF1 "night shift")? A CEA link should never produce one; the rule
 * exists so a design that somehow acquires a night duty says so loudly instead of scoring well on the night factors.
 * @param {unknown} shift
 */
export function coversNightWindow(shift) {
    const st = startMinutes(shift);
    const len = dutyMinutes(shift);
    if (st === null || len === null) return false;
    // Exact interval overlap, NOT a sampled walk: 15-minute samples missed "23:50-00:05". On the one
    // rule whose job is to be a loud alarm, an answer that depends on where samples fall is worse than none.
    const end = st + len;   // st < 1440 and len <= 1440, so end < 2880 — two windows cover it
    const hits = (/** @type {number} */ from) => st < from + EARLY_FROM && end > from;
    return hits(0) || hits(24 * 60);
}

/**
 * Flatten a design into the circular sequence a PERSON experiences: line 1 Sun→Sat, line 2 Sun→Sat, …, wrapping from
 * the last line to the first. Every fatigue rule reads this, because the factors are about a person's pattern, not a
 * line.
 * @param {Object} patterns
 * @param {number} [lines=ROTATING_LINES]
 */
export function toSequence(patterns, lines = ROTATING_LINES) {
    const out = [];
    for (let pos = 1; pos <= lines; pos++) {
        const row = /** @type {Record<string, any>} */ (patterns)?.[String(pos)];
        for (const d of DAYS) out.push({ line: pos, day: d, shift: row?.[d] ?? 'RD' });
    }
    return out;
}

/**
 * Longest run of worked days NOT broken by a 48-hour break (FF11: "more than 13 consecutive shifts without a 48h
 * break") — not the same as `runDesignChecks`' longest run of consecutive days.
 *
 * A SINGLE rest day is not COUNTED as a 48h break; two together always are. One alone usually gives less (not always:
 * an early finish then a late start can leave 49h 10m), so the detail never says it "is not a 48h break". Counting
 * pairs only can OVERSTATE a run, never understate it — the safe direction. Six on / one off / six on is a 12-shift run
 * for FF11 and two 6-day runs for the existing check.
 * @param {Array<{shift: any}>} seq
 */
export function longestRunBetween48hBreaks(seq) {
    const n = seq.length;
    if (!n) return 0;
    // Shifts in the whole cycle — the cap on the answer. A SPARE week contributes four, not seven (else the cap
    // re-admits the over-count): Monday to Saturday, and a spare Sunday is overtime on top, adding one
    // (`spareDrawsOnFour`).
    const spareWeeks = new Set();
    let spareSundays = 0;
    for (let i = 0; i < n; i++) {
        if (seq[i].shift !== 'SPARE') continue;
        if (spareDrawsOnFour(i)) spareWeeks.add(Math.floor(i / 7));
        else spareSundays++;
    }
    const workedTotal = seq.filter(x => isWorked(x.shift) && x.shift !== 'SPARE').length
        + spareWeeks.size * SPARE_WORKED_DAYS + spareSundays;

    // Is there a 48h break ANYWHERE? If not, the run is every worked day in the cycle, recurring forever. Capping at
    // the sequence LENGTH would count rest days as shifts and imply the run ends.
    let has48 = false;
    for (let i = 0; i < n && !has48; i++) {
        if (isRest(seq[i].shift) && isRest(seq[(i + 1) % n].shift)) has48 = true;
    }
    if (!has48) return workedTotal;

    let best = 0, run = 0, restRun = 0;
    // Per-line budget for the spare weeks — see the SPARE note in the doc comment.
    /** @type {Map<number, number>} */
    const spent = new Map();
    // Two laps so a run spanning the wrap point is measured whole.
    for (let i = 0; i < n * 2; i++) {
        const idx = i % n;
        const s = seq[idx].shift;
        if (s === 'SPARE') {
            // A spare week is FOUR duties, its three rest days not necessarily adjacent — so at worst it supplies NO
            // 48h break while adding four shifts. Four, and no reset, is the honest ceiling.
            //
            // Keyed on the UNMODDED index, so the second lap (the run wrapping the cycle end) gets its own budget;
            // sharing it would silently truncate exactly the run the lap is for. A spare SUNDAY is overtime and spends
            // none of the four.
            const line = Math.floor(i / 7);
            const used = spent.get(line) || 0;
            const drawsOnFour = spareDrawsOnFour(i);
            if (!drawsOnFour || used < SPARE_WORKED_DAYS) {
                // A spare duty is a SHIFT, so it honours the same reset the worked branch does —
                // without it the bilingual roster read 23 against a true worst case of 15.
                if (restRun >= 2) run = 0;
                if (drawsOnFour) spent.set(line, used + 1);
                restRun = 0;
                run++;
                if (run > best) best = run;
            }
            continue;
        }
        if (isWorked(s)) {
            if (restRun >= 2) run = 0;      // a 48h break resets the count
            restRun = 0;
            run++;
            if (run > best) best = run;
        } else {
            restRun++;
        }
    }
    return Math.min(best, workedTotal);
}

/**
 * Longest run of consecutive worked days, wrapping — delegated to `worstCaseWorkedRun` (link-designer-design.js) so
 * there is ONE reading of what a spare week costs a person. It must never grow its own copy of the rule.
 * @param {Array<{shift:any}>} seq
 */
export function longestWorkedRun(seq) {
    return worstCaseWorkedRun(seq);
}

/**
 * Longest run of consecutive duties satisfying `pred`, wrapping. Used for FF15 (early shifts) and
 * FF10 (12h day shifts).
 * @param {Array<{shift:any}>} seq
 * @param {(shift:any) => boolean} pred
 */
export function longestRunOf(seq, pred) {
    const n = seq.length;
    if (!n) return 0;
    let best = 0, run = 0;
    for (let i = 0; i < n * 2; i++) {
        if (pred(seq[i % n].shift)) { run++; if (run > best) best = run; } else run = 0;
    }
    return Math.min(best, n);
}

/**
 * FF8b — blocks of consecutive early starts followed by fewer than 2 rest days.
 *
 * INTERPRETATION: a "block" is two or more consecutive early starts; counting a single early start then one rest day
 * would fire on almost every design. Returns the offending blocks so the UI can name them.
 *
 * CIRCULAR: a scan from index 0 cuts a block straddling the wrap into two blocks of one, reported as nothing. So the
 * scan begins at the first NON-early day and laps once.
 * @param {Array<{shift:any, line:number, day:string}>} seq
 */
export function earlyBlocksWithShortRecovery(seq) {
    const n = seq.length;
    /** @type {Array<{fromLine:number, fromDay:string, blockLength:number, restDays:number}>} */
    const out = [];
    if (!n) return out;

    const origin = seq.findIndex(x => !isEarlyStart(x.shift));
    if (origin === -1) {
        // Every duty in the rotation is an early start — one unbroken block with no recovery at all.
        return [{ fromLine: seq[0].line, fromDay: seq[0].day, blockLength: n, restDays: 0 }];
    }
    const at = (/** @type {number} */ k) => seq[(origin + k) % n];

    let i = 0;
    while (i < n) {
        if (!isEarlyStart(at(i).shift)) { i++; continue; }
        let j = i;
        while (j < n && isEarlyStart(at(j).shift)) j++;
        const blockLen = j - i;
        if (blockLen >= 2) {
            let rest = 0;
            for (let k = j; k < j + 2; k++) {
                if (isRest(at(k).shift)) rest++; else break;
            }
            if (rest < 2) {
                out.push({ fromLine: at(i).line, fromDay: at(i).day, blockLength: blockLen, restDays: rest });
            }
        }
        i = j;
    }
    return out;
}

/**
 * Maximum hours worked in any rolling 7-day window, on the duties the rota FIXES. A FLOOR, not an estimate (SPARE
 * carries no times). MRSF's threshold is 55h in 7 days; the verdict is taken on `worstHoursInAny7Days`, and this is the
 * certain half of the row.
 * @param {Array<{shift:any}>} seq
 */
export function maxHoursInAny7Days(seq) {
    return Math.round((maxMinutesInAny7Days(seq) / 60) * 10) / 10;
}

/**
 * The same rolling week in whole MINUTES. The 55-hour verdict is taken on minutes, never rounded hours: 55h 02m rounds
 * to 55.0, and "more than 55" asked of 55.0 says no.
 * @param {Array<{shift:any}>} seq
 */
function maxMinutesInAny7Days(seq) {
    const n = seq.length;
    let best = 0;
    for (let i = 0; i < n; i++) {
        let mins = 0;
        for (let k = 0; k < 7; k++) mins += dutyMinutes(seq[(i + k) % n].shift) ?? 0;
        if (mins > best) best = mins;
    }
    return best;
}

/**
 * What one worked day of a cover week counts for in the 55-hour worst case: a quarter of the contracted week — 8h 45m.
 * A cover week IS the contracted week, Monday to Saturday (`weeklyHours` counts it as one, owner), worked as four
 * duties, so this is the app's own reading rather than a figure chosen for the row. Its Sunday is overtime of unknown
 * length on top, and counts the same: one stated assumption, not two.
 */
export const COVER_DUTY_MINUTES = CONTRACTED_HOURS_PER_WEEK * 60 / SPARE_WORKED_DAYS;

/** The family of the night-shift factors that cannot apply to a link with no nights — named once, because the Design
 *  checks card rolls those rows up into one line by it (link-designer-analysis.js), and a second spelling silently
 *  stopped the rollup. A heading, not a verdict: whether a row APPLIES is its `status`. */
export const NIGHT_FAMILY = 'Night shifts';

/** The assumption in words, written once: the row, the Design checks note and the compare card all say it. */
export const COVER_DUTY_WORDS = `a quarter of the contracted week (${hmFromHours(COVER_DUTY_MINUTES / 60)})`;

/**
 * Maximum hours in any rolling 7-day window at a cover week's WORST — the reading every run in this module takes ("A
 * cover week is an unknown, not a no", link-designer.md); the floor above reads CLEAR on designs that cross 55 when a
 * cover week falls badly.
 *
 * A spare day is a duty of `COVER_DUTY_MINUTES`, with the run rules' two bounds: FOUR of Monday to Saturday
 * (`spareDrawsOnFour`), placed as badly as the window allows, plus its Sunday. Each window's own worst is exact for a
 * maximum (as `worstCaseWorkedRun` argues: no two windows need one week's placement at once), and any four days a
 * window can reach lie in one block of four, so this is the pack's block-placement worst too.
 *
 * Keyed on the UNMODDED position, as FF11's is: a window that laps the rotation meets the next week of a line, with
 * four duties of its own.
 * @param {Array<{shift:any}>} seq
 * @returns {number} hours, to one decimal
 */
export function worstHoursInAny7Days(seq) {
    return Math.round((worstMinutesInAny7Days(seq) / 60) * 10) / 10;
}

/** `worstHoursInAny7Days` in whole minutes, which the verdict is taken on. @param {Array<{shift:any}>} seq */
function worstMinutesInAny7Days(seq) {
    const n = seq.length;
    let best = 0;
    for (let i = 0; i < n; i++) {
        /** Duties this window has already given each cover week. @type {Map<number, number>} */
        const spent = new Map();
        let mins = 0;
        for (let k = 0; k < 7; k++) {
            const s = seq[(i + k) % n].shift;
            if (s !== 'SPARE') { mins += dutyMinutes(s) ?? 0; continue; }
            if (!spareDrawsOnFour(i + k)) { mins += COVER_DUTY_MINUTES; continue; }   // its Sunday: overtime on top of the four
            const week = Math.floor((i + k) / 7), used = spent.get(week) || 0;
            if (used < SPARE_WORKED_DAYS) { spent.set(week, used + 1); mins += COVER_DUTY_MINUTES; }
        }
        if (mins > best) best = mins;
    }
    return best;
}

/**
 * Minutes as the 55-hour row prints them: one decimal, gaining a second only where one would read 55 beside a figure
 * over it — 55h 02m prints as 55.03, never 55.
 * @param {number} mins
 */
function _hours55(mins) {
    const one = Math.round((mins / 60) * 10) / 10;
    return mins > 55 * 60 && one <= 55 ? Math.round(mins / 0.6) / 100 : one;
}

/**
 * FF19 — successive shift start times varying by more than 2 hours.
 *
 * Counted only WITHIN a block of consecutive working days: a rest day resets it. That reading is the OWNER'S (28 Sep
 * 2026), more lenient than ORR's wording, so the row keeps its "(definition to confirm)" flag — why, at the FF19 row
 * below. Counting across rest days inflates the figure on any pattern with scattered ones (roughly triple on the live
 * link when it was measured).
 * @param {Array<{shift:any, line:number, day:string}>} seq
 * @param {number} [thresholdMinutes] - FF19's threshold, the generator's wave span; a test may pass another
 */
export function startTimeJumps(seq, thresholdMinutes = GENTLE_THRESHOLD_MINUTES) {
    const n = seq.length;
    const out = [];
    for (let i = 0; i < n; i++) {
        const a = seq[i], b = seq[(i + 1) % n];
        if (!isWorked(a.shift) || !isWorked(b.shift)) continue;   // within a working block only
        const sa = startMinutes(a.shift), sb = startMinutes(b.shift);
        if (sa === null || sb === null) continue;                  // SPARE has no time to compare
        const delta = Math.abs(sb - sa);
        if (delta > thresholdMinutes) {
            out.push({ line: a.line, day: a.day, from: a.shift, to: b.shift, deltaMinutes: delta });
        }
    }
    return out;
}

/**
 * FF17 — backward rotation: steps within a working block where the next duty starts EARLIER — ORR's own definition
 * (Managing rail staff fatigue, Aug 2024, 7.68), settled by the owner. Reported as backward against
 * forward steps, so the overall direction is visible rather than asserted.
 * @param {Array<{shift:any, line:number, day:string}>} seq
 */
export function rotationDirection(seq) {
    const n = seq.length;
    let backward = 0, forward = 0;
    const steps = [];
    for (let i = 0; i < n; i++) {
        const a = seq[i], b = seq[(i + 1) % n];
        if (!isWorked(a.shift) || !isWorked(b.shift)) continue;
        const sa = startMinutes(a.shift), sb = startMinutes(b.shift);
        if (sa === null || sb === null) continue;
        if (sb < sa) { backward++; steps.push({ line: a.line, day: a.day, from: a.shift, to: b.shift }); }
        else if (sb > sa) forward++;
    }
    return { backward, forward, steps };
}

/** @typedef {{code:string, title:string, family:string, status:'present'|'clear'|'standing'|'n/a',
 *             value?:number|string, threshold?:number|string, detail?:string, confirm?:boolean}} FatigueResult */

/**
 * What a cover week can add to a run at worst — one clause, so every qualifying row says it the same way. Four duties
 * Monday to Saturday, plus a Sunday as overtime (`spareDrawsOnFour`).
 */
const COVER_WEEK_ADDS = `a cover week can supply up to ${SPARE_WORKED_DAYS} more on Monday to Saturday, and one on its `
    + 'Sunday as overtime, whose times are not yet assigned';

/**
 * The sentence a spare-aware run owes its reader: the worst case is on screen, so say where the extra days came from and
 * how long a run gets without them. TWO RUNS, NEVER ONE: the longest with no cover day in it is often somewhere else in
 * the link, so it is never described as part of the worst one. Silent when there is nothing to qualify, so a design with
 * no cover week reads clean.
 * @param {number} worst @param {number} certain @param {string} what
 */
function _spareCaveat(worst, certain, what) {
    if (worst === certain) return `Longest run of ${what} is ${worst}.`;
    return `Longest run of ${what} is ${worst} in the worst case, where ${COVER_WEEK_ADDS}. The longest with no cover day in it is ${certain}.`;
}

/**
 * Assess a design against the p3 fatigue factors.
 *
 * @param {Object} patterns - { "1".."N": { sun..sat } }
 * @param {number} [lines=ROTATING_LINES]
 * @param {{ window?: any }} [opts] - the design's staffed window, which FF2's sentence names; the
 *   default window when it is not given
 * @returns {{results: FatigueResult[], present: number, standing: number, confirmNeeded: number, hoursAreFloor: boolean}}
 */
export function assessFatigue(patterns, lines = ROTATING_LINES, { window: win } = {}) {
    // A missing patterns object reads as all-rest everywhere — `toSequence` already did; the FF18
    // `scoreOrder` and FF13 `runDesignChecks` below dereference it raw, so normalise it once here.
    patterns = patterns || {};
    const seq = toSequence(patterns, lines);
    const timed = seq.filter(x => startMinutes(x.shift) !== null);
    // Hours are a FLOOR only where a spare day counts zero (the header's caveat) — never the constant `true`, which
    // told an exact design its "real totals are higher". A worked cell with no readable time also counts zero; the
    // hours row names those, and an import refuses them.
    const hoursAreFloor = seq.some(x => x.shift === 'SPARE');

    /** @type {FatigueResult[]} */
    const results = [];
    const add = (/** @type {FatigueResult} */ r) => results.push(r);

    // ── Time of day ──────────────────────────────────────────────────────────
    const nights = seq.filter(x => coversNightWindow(x.shift));
    add({ code: 'FF1', family: 'Time of day', title: 'Night shift covering 00:00–05:00',
        status: nights.length ? 'present' : 'n/a',
        value: nights.length,
        detail: nights.length
            ? `${nights.length} dut${nights.length === 1 ? 'y reaches' : 'ies reach'} into 00:00–05:00 — this link has no night shifts, so ${nights.length === 1 ? 'it needs' : 'they need'} checking.`
            : 'No duty reaches into 00:00–05:00. Customer Experience Ambassadors (CEAs) do not work nights.' });

    const earlies = seq.filter(x => isEarlyStart(x.shift));
    // The opening is the DESIGN's window, not a fixed 06:20. `standing` means "from the operation, not this design"
    // (point 3), true only while the opening falls in 05:00–07:00; otherwise these starts are this design's own and
    // count as `present`. One sentence per case.
    const opens = normaliseWindow(win).monSat.start;
    const opensMin = windowMinutes(opens);
    const opensEarly = opensMin !== null && opensMin >= EARLY_FROM && opensMin < EARLY_TO;
    const opensBefore = opensMin !== null && opensMin < EARLY_FROM;
    const ff2Count = `${earlies.length} of ${timed.length} timed duties.`;
    add({ code: 'FF2', family: 'Time of day', title: 'Early shift starting 05:00–07:00',
        status: earlies.length ? (opensEarly ? 'standing' : 'present') : 'clear',
        value: earlies.length,
        detail: earlies.length
            ? (opensEarly
                ? `${ff2Count} Unavoidable on this link — the station opens at ${opens} Monday to Saturday — so this is a property of the operation, not of the design.`
                : opensBefore
                    ? `${ff2Count} The staffed window opens at ${opens} Monday to Saturday, before 05:00, so the opening does not need these starts — they come from this design.`
                    : `${ff2Count} The staffed window opens at ${opens} Monday to Saturday, so these starts come before the opening — they come from this design, not from the operation.`)
            : 'No duty starts between 05:00 and 07:00.' });

    const veryEarly = seq.filter(x => isVeryEarlyStart(x.shift));
    add({ code: 'FF3', family: 'Time of day', title: 'Very early shift starting before 05:00',
        status: veryEarly.length ? 'present' : 'clear', value: veryEarly.length });

    // ── Duty length ──────────────────────────────────────────────────────────
    // NOT APPLICABLE and CLEAR are different answers: a very early duty present but none over 8h is CLEAR, or it
    // contradicts the FF3 row, which counted those same duties.
    const veryEarlyOver8 = veryEarly.filter(x => (dutyMinutes(x.shift) ?? 0) > 8 * 60);
    add({ code: 'FF4', family: 'Duty length', title: 'Very early shift (before 05:00) over 8h', threshold: '8h',
        status: veryEarlyOver8.length ? 'present' : (veryEarly.length ? 'clear' : 'n/a'),
        value: veryEarly.length ? veryEarlyOver8.length : undefined,
        detail: veryEarly.length
            ? (veryEarly.length === 1
                ? `1 duty starts before 05:00, and it ${veryEarlyOver8.length ? 'runs' : 'does not run'} over 8h.`
                : `${veryEarly.length} duties start before 05:00; ${veryEarlyOver8.length} of them ${veryEarlyOver8.length === 1 ? 'runs' : 'run'} over 8h.`)
            : 'No duty starts before 05:00.' });

    const over12 = seq.filter(x => (dutyMinutes(x.shift) ?? 0) > 12 * 60);
    add({ code: 'FF5', family: 'Duty length', title: 'Day shift over 12h', threshold: '12h',
        status: over12.length ? 'present' : 'clear', value: over12.length });

    const earlyOver10 = seq.filter(x => isEarlyStart(x.shift) && (dutyMinutes(x.shift) ?? 0) > 10 * 60);
    add({ code: 'FF7', family: 'Duty length', title: 'Early shift over 10h', threshold: '10h',
        status: earlyOver10.length ? 'present' : 'clear', value: earlyOver10.length });

    // ── Recovery time ────────────────────────────────────────────────────────
    const ff8b = earlyBlocksWithShortRecovery(seq);
    // The WORST block is ONE block, chosen by a stated rule — the fewest rest days after it, then the
    // longest — and described whole, never figures from two blocks describing one that does not exist.
    const ff8bWorst = ff8b.reduce((w, b) =>
        (b.restDays < w.restDays || (b.restDays === w.restDays && b.blockLength > w.blockLength) ? b : w), ff8b[0]);
    add({ code: 'FF8b', family: 'Recovery time', title: 'Fewer than 2 days rest after a block of early starts',
        status: ff8b.length ? 'present' : 'clear', value: ff8b.length, threshold: '2 days',
        detail: ff8bWorst
            ? `Worst: a block of ${ff8bWorst.blockLength} early starts from line ${ff8bWorst.fromLine} ${DAY_LONG[ff8bWorst.fromDay] ?? ff8bWorst.fromDay}, `
              + `followed by ${ff8bWorst.restDays === 0 ? 'no rest day' : `${ff8bWorst.restDays} rest day${ff8bWorst.restDays === 1 ? '' : 's'}`}.`
            : 'Every block of 2+ consecutive early starts is followed by at least 2 rest days.' });

    const ff11 = longestRunBetween48hBreaks(seq);
    add({ code: 'FF11', family: 'Recovery time', title: 'More than 13 consecutive shifts without a 48h break',
        status: ff11 > 13 ? 'present' : 'clear', value: ff11, threshold: 13,
        detail: `Longest run between two-day breaks is ${ff11} shifts. A two-day break is two rest days together, always more than 48 hours off. A single rest day does not reset this count, even when the shifts either side leave 48 hours, so it can only overstate a run.`
            + (seq.some(x => x.shift === 'SPARE')
                ? ` A cover week is ${SPARE_WORKED_DAYS} duties on Monday to Saturday, and its Sunday can be worked as overtime on top; its rest days need not fall together — so in the worst case it adds ${SPARE_WORKED_DAYS + 1} shifts and no break.`
                : '') });

    // ── Cumulative ───────────────────────────────────────────────────────────
    // FF10 and FF15 use `runLengthsWhere` with `requireMatch`, never a plain scan (the header's "A cover week is an
    // unknown, not a no"). A 12-HOUR shift is twelve hours or more: "more than twelve" never fired on exactly-12h days,
    // the commonest 12h duty.
    const is12h = (/** @type {unknown} */ s) => (dutyMinutes(s) ?? 0) >= 12 * 60;
    const runs10 = runLengthsWhere(seq, is12h, { requireMatch: true });
    const ff10 = runs10.length ? Math.max(...runs10) : 0;
    add({ code: 'FF10', family: 'Cumulative', title: 'More than 4 consecutive 12h day shifts',
        status: ff10 > 4 ? 'present' : 'clear', value: ff10, threshold: 4,
        detail: _spareCaveat(ff10, longestRunOf(seq, is12h), '12-hour day shifts') });

    const runs15 = runLengthsWhere(seq, isEarlyStart, { requireMatch: true });
    const ff15 = runs15.length ? Math.max(...runs15) : 0;
    add({ code: 'FF15', family: 'Cumulative', title: 'More than 4 consecutive early shifts in a rotating pattern',
        status: ff15 > 4 ? 'present' : 'clear', value: ff15, threshold: 4,
        detail: _spareCaveat(ff15, longestRunOf(seq, isEarlyStart), 'early shifts') });

    const consec = longestWorkedRun(seq);
    add({ code: 'MRSF', family: 'Cumulative', title: 'More than 12 consecutive day shifts',
        status: consec > 12 ? 'present' : 'clear', value: consec, threshold: 12 });

    // THE VERDICT IS ON A COVER WEEK'S WORST CASE, as every run above is — on the floor a design read CLEAR at 50.9
    // while a badly falling cover week took it over 60. The worst case is shown, the floor beside it (as `_spareCaveat`
    // does). Both MINUTES first: the verdict is never asked of a rounded figure (`_hours55`).
    const floor7 = maxMinutesInAny7Days(seq), worst7 = worstMinutesInAny7Days(seq), over55 = worst7 > 55 * 60;
    // The cover week's duties, from the constant and in ONE clause for both sentences.
    const coverDuties = `its ${SPARE_WORKED_DAYS} duties on Monday to Saturday`;
    add({ code: 'MRSF', family: 'Cumulative', title: 'More than 55 hours worked in any 7-day period',
        status: over55 ? 'present' : 'clear', value: _hours55(worst7), threshold: 55,
        detail: !hoursAreFloor ? undefined
            : worst7 === floor7
                ? `A cover week's times are not yet assigned. Counted at its worst — ${coverDuties} placed as badly as they can be, and its Sunday worked as overtime, each as ${COVER_DUTY_WORDS} — it makes no seven days longer than this.`
                : `${_hours55(worst7)} hours in the worst case, and ${_hours55(floor7)} on the duties the link fixes. A cover week's times are not yet assigned, so ${coverDuties} are placed as badly as they can be and its Sunday is worked as overtime, each counted as ${COVER_DUTY_WORDS}.`
                  + (over55 && floor7 <= 55 * 60 ? ' Over 55 only if a cover week falls that way — and the worst case is what is reported, as for every run in this panel.' : '') });

    // ── THE ORR SHEET'S OTHER TWO MRSF ROWS (see the header) ────────────────

    // "More than 7 consecutive 8h shifts" — read as EIGHT HOURS OR MORE, the direction that reports rather than stays
    // quiet ("exactly 8h" would silence the row on this link). Settled by the owner, so no `confirm`.
    // `runLengthsWhere`, NOT `longestRunOf`: a plain scan treats a cover week as a BREAK, and would tick a run whose
    // worst case is over the threshold.
    const runs8 = runLengthsWhere(seq, s => (dutyMinutes(s) ?? 0) >= 8 * 60, { requireMatch: true });
    const eightPlus = runs8.length ? Math.max(...runs8) : 0;
    const certain8 = longestRunOf(seq, s => (dutyMinutes(s) ?? 0) >= 8 * 60);
    // SETTLED (owner decision): "8h shifts" means eight hours or more — the reading this row already took.
    add({ code: 'MRSF', family: 'Cumulative', title: 'More than 7 consecutive 8h shifts',
        status: eightPlus > 7 ? 'present' : 'clear', value: eightPlus, threshold: 7,
        detail: _spareCaveat(eightPlus, certain8, 'duties of 8 hours or more')
            + (eightPlus !== certain8
                ? ' The worst case is what is reported, because a factor that goes quiet when a cover week sits in the middle of a long stretch is the '
                  + 'one thing this panel must not do.'
                : '')
            + ' An 8h shift is read as eight hours or more (confirmed 28 Sep 2026): a nine-hour duty is no less'
            + ' tiring than an eight-hour one.' });

    // NOT APPLICABLE to a link (rotating by construction; FF15 is its rotating counterpart), and rendered saying so:
    // not-applicable, clear and standing are three answers and none is silence.
    add({ code: 'MRSF', family: 'Cumulative', title: 'More than 6 consecutive night or early shifts in a permanent pattern',
        status: 'n/a', value: 'rotating pattern',
        detail: 'This link is a rotating pattern, so the permanent-pattern rule does not apply. '
            + 'FF15 above is the rotating equivalent, and its threshold is lower (4).' });

    // ── Circadian phase shift ────────────────────────────────────────────────
    // FF17 SETTLED (owner decision): ORR (Managing rail staff fatigue, Aug 2024, 7.68) defines backward rotation as starting
    // earlier than the previous shift and forward as later, and asks for forward rotation (7.67) — the step count is
    // that definition, applied per step.
    const rot = rotationDirection(seq);
    add({ code: 'FF17', family: 'Circadian', title: 'Backward rotating pattern',
        status: rot.backward > rot.forward ? 'present' : 'clear',
        value: `${rot.backward} backward / ${rot.forward} forward`,
        detail: 'ORR defines backward rotation as starting a shift earlier than the previous one, and asks for forward-rotating patterns (Managing rail staff fatigue, 7.67–7.68). Counted as steps within a working block; present when backward steps outnumber forward ones.' });

    // FF18 — THE CADENCE IS STANDING, THE STEP IS EXTRA INFORMATION.
    //
    // NEVER HARDCODE THIS STATUS. The row reports THIS design's week-to-week step — typical, worst, and
    // boundaries over 2h (ORR's FF19 threshold) — by the same `scoreOrder` the line-order switches optimise. It stays
    // `standing` when measurable, never `present` above a figure: ORR gives no FF18 threshold, and inventing one is the
    // pass/fail rendering this panel must never produce. No timed line: no measurable step, `n/a`.
    // Lines 1..lines, NOT the design's keys: a design saved at an older, longer rotation stores surplus lines. A
    // missing line is unmeasurable, not skipped.
    const ff18Order = Array.from({ length: lines }, (_, i) => String(i + 1));
    const adj = scoreOrder(patterns, ff18Order);
    // Measurable iff at least one BOUNDARY actually produced a step — an empty design must never report
    // "typically 0h 0m a week".
    const stepMeasurable = ff18Order.length - adj.unmeasurable > 0;
    // NOT-APPLICABLE only when no line carries a time at all: a part-built design whose drawn lines are
    // not NEIGHBOURS (1, 3, 5) measures no boundary but stays `standing`, saying why.
    const anyTimed = timed.length > 0;
    // FF18 SETTLED (owner decision, on ORR's text): ORR's concern is how OFTEN shift type changes — rapid (about two
    // days) or slow (about 21) rotation "may be preferable to a rotating shift pattern that changes about once a week"
    // (7.68). A weekly link changes about once a week by construction, so the row is `standing` for every link; the
    // step above is extra information, not the definition.
    add({ code: 'FF18', family: 'Circadian', title: 'Rotating pattern of about a week',
        status: stepMeasurable || anyTimed ? 'standing' : 'n/a',
        value: stepMeasurable
            ? `${lines}-line rotation · typically ${_hm(adj.gentleMean)} a week`
            : `${lines}-line rotation`,
        // Both the chip and the sentence read the SAME constant `scoreOrder` counted against, so the
        // stated threshold cannot drift from the one actually applied.
        threshold: stepMeasurable ? `${GENTLE_THRESHOLD_MINUTES / 60}h` : undefined,
        detail: stepMeasurable
            ? `ORR's concern is how often a person's shift type changes: rotating about once a week is less preferable than rapid (about two days per shift type) or slow (about 21 days) rotation (Managing rail staff fatigue, 7.68). A link moves every person one line a week by construction, so this applies to every link. What a design does control is how far the working day moves at each weekly step — shown as extra information: here the typical move is ${_hm(adj.gentleMean)}, the largest is ${_hm(adj.gentleWorst)}, and ${adj.gentleOver} of ${lines} line boundaries move by more than ${GENTLE_THRESHOLD_MINUTES / 60} hours.${adj.unmeasurable ? ` ${adj.unmeasurable} boundaries carry no times (spare or unfilled weeks) and are excluded rather than counted as no change.` : ''}`
            : anyTimed
                ? `No two neighbouring lines both carry start times yet, so the week-to-week step cannot be measured. The ${lines}-line weekly cadence still applies.`
                : `No line carries a start time, so the week-to-week step cannot be measured. The ${lines}-line weekly cadence still applies.` });

    // FF19 keeps `confirm` deliberately (owner decision). The owner chose this reading (a rest day resets it) because
    // ORR's literal wording ("avoid consecutive duties with large variations in start times", 7.71) counts across rest
    // days, and then every link with early and late weeks has the factor, so it stops telling designs apart. The
    // reading is the owner's, not ORR's, and an assessing manager should see that.
    const jumps = startTimeJumps(seq);
    add({ code: 'FF19', family: 'Circadian', title: 'Successive start times varying by more than 2 hours', confirm: true,
        status: jumps.length ? 'present' : 'clear', value: jumps.length, threshold: '2h',
        detail: 'Counted only within a block of consecutive working days — a rest day is treated as time to adjust. ORR’s wording is stricter (“avoid consecutive duties with large variations in start times”, Managing rail staff fatigue, 7.71): counted across rest days, every link with early and late weeks has this factor.' });

    // ── Night-shift factors that cannot apply to a link with no nights ───────
    for (const [code, title] of [
        ['FF6',  'Night shift over 10h'], ['FF8', 'Less than 2 days rest after consecutive nights'],
        ['FF9',  'Less than 14h rest in any 24h for night shifts'], ['FF12', 'Only one day rest after night shifts'],
        ['FF14', 'More than 4 consecutive nights in a rotating pattern'],
        ['FF16', 'More than 3 consecutive night shifts over 8h'], ['FF20', 'First night shift'],
    ]) {
        // FAMILY IS `NIGHT_FAMILY`, not 'Night (not applicable)': the family is a heading, and whether it APPLIES is
        // per-row `status` — a verdict in the name would print an all-clear over rows that turned `present`.
        add({ code, family: NIGHT_FAMILY, title,
            status: nights.length ? 'present' : 'n/a',
            detail: nights.length ? 'A night duty is present, so this factor now needs assessing.' : undefined });
    }

    // FF13 IS the short-turnaround check, so it is read from runDesignChecks, never reimplemented — the two must never
    // disagree. Never hardcode a status (a hardcoded `clear` put FF13's green tick beneath an amber 6h25m turnaround):
    // a factor that cannot be computed gets no tick.

    const ff13 = runDesignChecks(patterns, lines).turnarounds;
    // Only asked when there is a turnaround: over none, the minimum is Infinity and the sentence is about nothing.
    // A negative shortest rest is an OVERLAP (a duty past midnight into a next-day start before its own
    // finish) and is said as one — as a signed figure it read "-2h -30m" for 1h 30m.
    const shortest = () => {
        const worst = Math.min(...ff13.map(t => t.restMinutes));
        return worst < 0
            ? `Two consecutive duties overlap: the second starts ${_hm(-worst)} before the first ends.`
            : `Shortest rest between consecutive duties is ${_hm(worst)}.`;
    };
    add({ code: 'FF13', family: 'Intervals between duties', title: 'Less than 12h rest in any 24h',
        status: ff13.length ? 'present' : 'clear', value: ff13.length, threshold: `${MIN_REST_MINUTES / 60}h`,
        detail: ff13.length
            ? `${shortest()} Same finding as the short-turnaround check above — one rule, reported twice.`
            : `Every pair of consecutive duties has at least ${MIN_REST_MINUTES / 60} hours between them. Same rule as the short-turnaround check above.` });

    return {
        results,
        present: results.filter(r => r.status === 'present').length,
        // Counted SEPARATELY from `present`, never added: a standing characteristic of the operation is not a finding
        // about this design, and one combined total would say it was.
        standing: results.filter(r => r.status === 'standing').length,
        confirmNeeded: results.filter(r => r.confirm).length,
        hoursAreFloor,
    };
}

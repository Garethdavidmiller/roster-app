// @ts-check
/**
 * link-designer-design.js — Pure link-design maths for link-designer.html. No DOM, no Firebase, and no
 * imports, so it loads anywhere.
 *
 * Owns: shift classification, custom-time validation, coverage counting (per type and hourly), `restBetween`,
 * and the design quality checks. The auto-generator is `link-designer-generate.js` (its own rules are in its
 * header). Tested by link-designer-design.test.mjs.
 *
 * ── THE RULES THAT MUST SURVIVE AN EDIT ──
 * `ROTATING_LINES` is the ONE declaration of the rotation length. **Never write the number down** — not in a
 * module, prose or a `max` attribute (`link-designer-rotation-parity.test.mjs` fails on a literal; markup
 * uses a `.js-rotating-lines` span). A design SAVED at an older length is left alone — trimming destroys work
 * — so `#linksOverLengthNotice` says the surplus rows are kept but neither shown nor counted.
 * `normalisePatterns` pads legacy times on load, so `classifyShift` and `startMinutes` share ONE time format
 * (`canonicaliseShift`).
 * SPARE IS A WHOLE WEEK, not a per-day headcount (`spareLines` reserves whole lines), and **four** duties of
 * seven (`SPARE_WORKED_DAYS`): counted as seven it bridged the blocks either side (15 consecutive days
 * against a true 9).
 * `weeklyHours` is **the mean week across the whole rotation**: **Sundays come out** (not contracted, so
 * counting them FLATTERS), and **a cover week counts as a full contracted week** (owner). A worked line with
 * no readable time is reported (`unreadableLines` / `complete`), never dropped.
 * `endMinutesAbs` is the ONE reading of a duty past midnight (inline copies erred *safer than the truth*);
 * `normaliseCustomShift` keeps refusing a wrapping value. `dutyMinutes` lives here, re-exported by
 * link-designer-fatigue.js — never a second copy.
 */

export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** THE WORKSPACE'S ONE SET OF DAY NAMES: each day key as a reader names it, short ('Mon') and whole ('Monday'). The
 *  grid, the heat map, the checks, the compare panel and the fatigue rows all read these, never a list of their own. */
export const DAY_SHORT = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
    sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' }));
export const DAY_LONG = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
    sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' }));

/**
 * The rotation length — ONE declaration: grid height, checks window and generator output are the SAME number.
 * The CEA (main) roster widened for staffing, the bilingual roster excluded entirely; set by the owner
 * (owner decision, with five cover weeks). Deliberately not written in this comment (link-designer.md,
 * invariant 1). A business figure with **no document behind it** — evidence class C (ROADMAP.md): fine as a
 * design parameter, never to be shown to a manager as a requirement (KNOWN_LIMITATIONS.md → Link Designer).
 * `link-designer-rotation-parity.test.mjs` fails on any literal, even a right one.
 */
export const ROTATING_LINES = 26;

/** Minimum rest between two timed shifts on consecutive days, in minutes. */
export const MIN_REST_MINUTES = 12 * 60;

/**
 * A spare WEEK is FOUR worked days of seven (owner decision): marked SPARE on all seven for cover, working
 * four (Monday to Saturday — `spareDrawsOnFour`), plus any Sunday RDW on top.
 */
export const SPARE_WORKED_DAYS = 4;

/**
 * A COVER WEEK — spare on every contracted day, Monday to Saturday. The Sunday is not asked: it may be SPARE,
 * rest or a timed RDW (requiring all seven read such a week as EMPTY, hiding a breach of the 219-day
 * ceiling). The rest repair protects all-SPARE rows only.
 * @param {Record<string, any>|null|undefined} row
 * @returns {boolean}
 */
export function isCoverWeek(row) {
    return !!row && DAYS.every(d => d === 'sun' || row[d] === 'SPARE');
}

/**
 * Does a SPARE day at `i` draw on its week's four duties? Monday to Saturday only (owner decision):
 * Sunday is never one of the four but can be worked ON TOP as RDW, so a worst-case scan counts a spare Sunday
 * as worked without spending the four. Agrees with `link-designer-limits.js`.
 * @param {number} i - index into a run sequence, SEVEN PER LINE in `DAYS` order
 */
export function spareDrawsOnFour(i) {
    return DAYS[i % 7] !== 'sun';
}

/**
 * The most consecutive worked days a link should ask — the owner's DESIGN TARGET, not a limit.
 * **One number, read in two places** (the generator's objective and the Design-checks panel). Well under
 * Chiltern's hard limit of 13 (`link-designer-limits.js`) and a different KIND of statement: the panel labels
 * it an aim and must go on doing so.
 */
export const DEFAULT_MAX_RUN = 6;

/**
 * The Weekends off row's aim (not a limit), declared once because the row and its `?` panel both quote it.
 */
export const WEEKENDS_OFF_AIM_PCT = 40;

/**
 * The longest run of consecutive worked days a line can be made to carry — the WORST CASE, since a spare
 * week's four duties may fall on any of Monday to Saturday and its Sunday can be worked as overtime.
 * NOT A SPARE WEEK COUNTED AS SEVEN — over-reporting is not "safe": it read the main cycle at 15 against a
 * true 9. 13 days is Chiltern's limit (post-Clapham Hidden standard), and a check reporting a breach that
 * does not exist teaches readers to discount the row.
 * The greedy scan is exact for a maximum (two runs never need one week's allocation at once). Two ADJACENT
 * spare weeks legitimately chain to nine (the bilingual roster's weeks 1 and 8 of 8).
 * @param {Array<{shift: any}>} seq - one person's journey, in day order, SEVEN PER LINE
 * @returns {number} the most consecutive worked days any arrangement of the spare weeks can produce
 */
export function worstCaseWorkedRun(seq) {
    const lengths = workedRunLengths(seq);
    return lengths.length ? Math.max(...lengths) : 0;
}

/**
 * The worst-case run from EVERY starting day, of whatever `counts` asks about. A caller that REPORTS takes the maximum,
 * never a total: a long run is counted once per starting day.
 *
 * ── WHY IT TAKES A PREDICATE ────────────────────────────────────────────────────────────────────
 * The spare-week budget is written once and the QUESTION is the parameter: a plain run scan for the
 * ORR's "more than 7 consecutive 8h shifts" treated a cover week as a BREAK and reported the default
 * design CLEAR at 5 against a worst case of 8 — the false assurance `link-designer-fatigue.js` names as its
 * dominant risk. Do not move the SPARE branch into the predicate: a spare day is an unknown rather
 * than a no, so it counts towards every question, capped at four a week; a `counts` answering for it
 * would either fuse the blocks either side (15 reported against a true 9) or break the run.
 *
 * `requireMatch` exists because a cover week may EXTEND a run and must not CREATE one: without it a
 * design with no 12-hour duty anywhere reports a run of four of them, a finding about nothing (the
 * cry-wolf rule). `workedRunLengths` leaves it off, correctly: a cover week with nothing either side
 * genuinely IS a run of worked days.
 *
 * @param {Array<{shift: any}>} seq - one person's journey, in day order, SEVEN PER LINE
 * @param {(shift: any) => boolean} counts - does a NON-spare day count towards the run?
 * @param {{requireMatch?: boolean}} [opts] - when set, a run of only spare days scores 0
 * @returns {number[]} one worst-case run length per starting day
 */
export function runLengthsWhere(seq, counts, { requireMatch = false } = {}) {
    const N = seq.length;
    if (!N) return [];
    /** @type {number[]} */ const out = [];
    for (let start = 0; start < N; start++) {
        /** Duties already spent in each spare week by THIS run. @type {Map<number, number>} */
        const spent = new Map();
        let run = 0;
        let sawMatch = false;
        for (let k = 0; k < N; k++) {
            const i = (start + k) % N;
            const s = seq[i].shift;
            if (s === 'SPARE') {
                // A spare day is an UNKNOWN, not a no: in the worst case it satisfies whatever is
                // counted. The budget is per WEEK — four, Monday to Saturday; its Sunday is overtime
                // on top, so it counts without spending the four.
                if (spareDrawsOnFour(i)) {
                    const line = Math.floor(i / 7);
                    const used = spent.get(line) || 0;
                    if (used >= SPARE_WORKED_DAYS) break;
                    spent.set(line, used + 1);
                }
                run++;
            } else if (counts(s)) {
                run++;
                sawMatch = true;
            } else {
                break;
            }
        }
        out.push(requireMatch && !sawMatch ? 0 : Math.min(run, N));
    }
    return out;
}

/** RD, OFF or empty is rest; SPARE is NOT. The Link Designer modules' ONE reading of a rest cell: the grid's amber
 *  "not yet designed" row, the hard limits, the import summary and the old-length test all ask this, never a copy that
 *  could disagree about `''` or `OFF`.
 *  @param {unknown} s @returns {s is null | undefined | '' | 'RD' | 'OFF'} */
export function isRest(s) { return !s || s === 'RD' || s === 'OFF'; }

/**
 * The HIGHEST line a design stores — its largest whole-number key, 0 for none. Not the COUNT of keys: a design missing
 * some early lines (a blank one gets a row only when a cell is painted) and holding a later one would count under the
 * rotation and hide its surplus. The over-length notice on screen and the printed masthead both read this, so the
 * screen and the paper cannot disagree about what a design holds.
 * @param {Record<string, any>|null|undefined} patterns
 * @returns {number}
 */
export function highestStoredLine(patterns) {
    let top = 0;
    for (const k of Object.keys(patterns || {})) {
        const n = Number(k);
        if (Number.isInteger(n) && n > top) top = n;
    }
    return top;
}

/**
 * The worst-case WORKED run from every starting day. Its maximum is `worstCaseWorkedRun`; the whole list is for the
 * ORDER OPTIMISER only (`link-designer-adjacency.js`): a maximum is a plateau to a local search, and the summed excess
 * is a gradient (as `blockExcess`). **Do not report the list, or any total derived from it** — a good gradient, a
 * meaningless statistic. @param {Array<{shift:any}>} seq
 */
export function workedRunLengths(seq) { return runLengthsWhere(seq, s => !isRest(s)); }

/**
 * Classify a shift into a colour/count class. CEAs do not work nights — 'night' is a defensive catch for
 * legacy or imported data (.claude/rules/link-designer.md → Design and save model).
 * @param {string} shift
 * @returns {'rd'|'spare'|'early'|'late'|'night'}
 */
export function classifyShift(shift) {
    if (isRest(shift)) return 'rd';
    if (shift === 'SPARE') return 'spare';
    // The SAME strict parser as the coverage maths (a looser one counted a shift in day totals but not the
    // heat map or turnaround checks). An unparseable value falls to 'night', a visible `N:` flag. Do NOT map
    // it to 'rd': that hides it again.
    const st = startMinutes(shift);
    if (st === null) return 'night';
    const h = Math.floor(st / 60);
    if (h >= 4 && h < 11) return 'early';
    if (h >= 11 && h < 21) return 'late';
    return 'night';
}

/**
 * Validate and pad a typed shift ("6:00-14:00" → "06:00-14:00"); null if not a valid pair. Starts 21:00–03:59
 * are refused — CEAs do not work nights.
 * @param {string|null} raw
 * @returns {string|null}
 */
export function normaliseCustomShift(raw) {
    if (!raw) return null;
    const m = raw.trim().match(/^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const [, h1, m1, h2, m2] = m;
    if (+h1 > 23 || +h2 > 23 || +m1 > 59 || +m2 > 59) return null;
    if (+h1 >= 21 || +h1 < 4) return null; // night start — not a CEA shift
    // Reject a wrapping (over-midnight) shift, e.g. "20:00-04:00": "CEA shifts never wrap" is
    // enforced at the input boundary, the first line of defence before endMinutesAbs.
    if ((+h2 * 60 + +m2) <= (+h1 * 60 + +m1)) return null;
    return `${h1.padStart(2, '0')}:${m1}-${h2.padStart(2, '0')}:${m2}`;
}

/**
 * ONE shift value in canonical form, or unchanged, so no two readers disagree about "6:00-14:00" (counted in
 * totals, absent from the heat map). Reachable through legacy/imported data; normalising ON LOAD is preferred
 * to loosening `TIME_PAIR`, which would leave two representations circulating for ever.
 * @template T
 * @param {T} shift
 * @returns {T|string} the padded "HH:MM-HH:MM" form, or the input untouched
 */
export function canonicaliseShift(shift) {
    if (typeof shift !== 'string') return shift;
    const m = shift.trim().match(/^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/);
    if (!m) return shift;
    const [, h1, m1, h2, m2] = m;
    if (+h1 > 23 || +h2 > 23 || +m1 > 59 || +m2 > 59) return shift;   // not a real time — leave alone
    return `${h1.padStart(2, '0')}:${m1}-${h2.padStart(2, '0')}:${m2}`;
}

/**
 * Canonicalise every cell; pure. A non-string cell becomes its string form (reads as 'night'); passed
 * through, the grid threw.
 * @param {any} patterns - { "1".."N": { sun..sat } }
 * @returns {Record<string, any>}
 */
export function normalisePatterns(patterns) {
    const out = /** @type {Record<string, any>} */ ({});
    for (const [pos, row] of Object.entries(patterns || {})) {
        if (!row || typeof row !== 'object') continue;
        const p = /** @type {Record<string, any>} */ ({}), r = /** @type {any} */ (row);
        for (const d of DAYS) if (d in r) p[d] = canonicaliseShift(r[d] == null ? r[d] : String(r[d]));
        out[pos] = p;
    }
    return out;
}

const TIME_PAIR = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;   // read WHOLE: real times at both ends, nothing between; midnight is `00:00`

/** Each shift string's [start, end] in minutes, or null — a design holds a few dozen distinct strings, and the generator and
 *  the checks ask about them millions of times. Bounded, so a stream of odd cells cannot grow it without end. */
const _pairs = /** @type {Map<string, [number, number] | null>} */ (new Map());
/** @param {unknown} shift @returns {[number, number] | null} */
function timePair(shift) {
    if (typeof shift !== 'string') return null;
    let v = _pairs.get(shift);
    if (v === undefined) {
        const m = shift.match(TIME_PAIR);
        v = m ? [(+m[1]) * 60 + (+m[2]), (+m[3]) * 60 + (+m[4])] : null;
        if (_pairs.size < 4096) _pairs.set(shift, v);
    }
    return v;
}

/** Start of a timed shift in minutes since midnight, or null for anything that is not one (RD, SPARE, a malformed cell). */
export function startMinutes(/** @type {unknown} */ shift) {
    return timePair(shift)?.[0] ?? null;
}

/** End of a timed shift in minutes since midnight, or null for anything that is not one. */
export function endMinutes(/** @type {unknown} */ shift) {
    return timePair(shift)?.[1] ?? null;
}

/**
 * End of a timed shift in minutes from the START day's midnight, so a duty past midnight returns > 24*60.
 * Inline readers made such a duty look SAFER (00:30 before an 06:20 start read as ~26h rest, truly 5h50).
 * `normaliseCustomShift`'s ban stays the first line of defence; this covers legacy data.
 * @param {unknown} shift
 * @returns {number|null}
 */
export function endMinutesAbs(shift) {
    const st = startMinutes(shift);
    const en = endMinutes(shift);
    if (st === null || en === null) return null;
    return en <= st ? en + 24 * 60 : en;
}

/**
 * A duty's length in minutes, or null. Here beside `endMinutesAbs` — exactly ONE reading, which `weeklyHours`
 * needs too.
 * @param {unknown} shift
 * @returns {number|null}
 */
export function dutyMinutes(shift) {
    const a = startMinutes(shift);
    const b = endMinutesAbs(shift);
    if (a === null || b === null) return null;
    return b - a;
}

/** Contracted hours a week, Sundays excluded — 140 hours per four-week period. */
export const CONTRACTED_HOURS_PER_WEEK = 35;

/**
 * Decimal hours → "34h 59m", the ONE hours formatter. Rounds TOTAL minutes first: two roundings rendered "34h
 * 60m".
 * @param {number} hours - non-negative decimal hours
 * @returns {string}
 */
export function hmFromHours(hours) {
    const mins = Math.round(hours * 60);
    return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

/**
 * A `weeklyHours` average as every surface states it: `hm`, `partial` (not all of the design could be measured), `text`
 * ("35h 00m (partial)" or "—"). One decision, so no surface omits "partial".
 * `complete` is the Sunday-free figure's; `completeAll` the figure with Sundays, which an unreadable Sunday makes partial too.
 * @param {{ exSunday: number|null, all?: number|null, complete: boolean, completeAll?: boolean }} wh @param {'exSunday'|'all'} [which]
 */
export function hoursFigure(wh, which = 'exSunday') {
    const done = which === 'all' ? (wh.completeAll ?? wh.complete) : wh.complete;
    const h = wh[which] ?? null, hm = h === null ? null : hmFromHours(h), partial = hm !== null && !done;
    return { hm, partial, text: hm === null ? '—' : hm + (partial ? ' (partial)' : '') };
}

/**
 * How many hours a week this design gives somebody.
 * SUNDAYS COME OUT: not contracted (`SUNDAY_FORBIDDEN_TYPES`), so folding them in would claim contracted
 * hours from non-contracted time. Both figures are returned; only `exSunday` compares with 35.
 * A COVER WEEK IS A PAID WEEK, AND THE AVERAGE IS OVER THE WHOLE ROTATION (owner decision): individual weeks
 * vary. An UNFILLED line is 0 hours and drags the mean (explained by "Lines not yet designed"). The live main
 * cycle measures **35.00** exactly. Every total is a FLOOR: an unreadable duty contributes nothing.
 * @param {Record<string, any>} patterns
 * @param {number} [rotatingLines]
 * @returns {{exSunday: number|null, all: number|null, sundayHours: number, exSundayHours: number,
 *            workingLines: number, coverLines: number, lines: number,
 *            duties: number, sundayDuties: number, unreadable: number, unreadableSundays: number, unreadableLines: number,
 *            loneSpareDays: number, complete: boolean, completeAll: boolean, target: number}}
 */
export function weeklyHours(patterns, rotatingLines = ROTATING_LINES) {
    let totalMin = 0, sundayMin = 0, duties = 0, sundayDuties = 0, unreadable = 0, unreadableSundays = 0;
    let workingLines = 0, coverLines = 0, unreadableLines = 0, loneSpareDays = 0;

    for (let w = 1; w <= rotatingLines; w++) {
        const row = /** @type {Record<string, any>} */ (patterns)?.[String(w)] || {};
        const cover = isCoverWeek(row);
        let lineIsTimed = false, lineHasWork = false;
        for (const d of DAYS) {
            const s = row[d];
            // A LONE SPARE DAY — Monday to Saturday, on a week that is not a whole cover week — is a
            // worked day whose time nobody has set. It makes the figure INCOMPLETE (`complete: false`,
            // as an unreadable line does), never zero hours under a tick.
            if (s === 'SPARE' && !cover && d !== 'sun') { loneSpareDays++; continue; }
            if (isRest(s) || s === 'SPARE') continue;
            lineHasWork = true;
            const m = dutyMinutes(s);
            // A worked cell we cannot read is COUNTED as unreadable rather than silently skipped —
            // otherwise a design full of malformed times reports a comfortable low average and
            // nothing says why. The panel prints this count when it is non-zero.
            if (m === null) { unreadable++; if (d === 'sun') unreadableSundays++; continue; }
            lineIsTimed = true;
            duties++; totalMin += m;
            if (d === 'sun') { sundayDuties++; sundayMin += m; }
        }
        if (cover) coverLines++;
        else if (lineIsTimed) workingLines++;
        // A WHOLE LINE NOBODY COULD READ: worked cells but no readable time — out of `workingLines`, so
        // counted separately, and the panel refuses to call the figure on-target while any exist.
        else if (lineHasWork) unreadableLines++;
    }

    // The average is over the WHOLE rotation and a cover week is a paid week (the header says why).
    const coverMin = coverLines * CONTRACTED_HOURS_PER_WEEK * 60;
    const exSundayMin = totalMin - sundayMin;
    const hrs = (/** @type {number} */ m) => Math.round((m / 60) * 100) / 100;
    const measured = workingLines + coverLines ? rotatingLines : 0;
    return {
        // null, never 0, when there is nothing to average — "0 hours a week" about an empty design
        // is a sentence that reads as a finding, and it is not one.
        exSunday: measured ? hrs((exSundayMin + coverMin) / measured) : null,
        all:      measured ? hrs((totalMin + coverMin) / measured) : null,
        exSundayHours: hrs(exSundayMin), sundayHours: hrs(sundayMin),
        workingLines, coverLines, lines: rotatingLines,
        duties, sundayDuties, unreadable, unreadableSundays, unreadableLines, loneSpareDays,
        // The figure covers only the lines and days it could measure. `false` is what lets the
        // renderer show a number without endorsing it — see the notes beside `unreadable`, `unreadableLines`
        // and `loneSpareDays` above. ANY unreadable worked cell, not only a whole line of them: one beside a
        // readable time left the figure low under a green tick whose own line said the real one is higher.
        // An unreadable SUNDAY leaves the Sunday-free figure exact (Sundays are out of it), so only `completeAll` says so.
        complete: unreadable - unreadableSundays === 0 && loneSpareDays === 0,
        completeAll: unreadable === 0 && loneSpareDays === 0,
        target: CONTRACTED_HOURS_PER_WEEK,
    };
}

/**
 * PER-LINE totals for the grid's right-hand columns, and the average days worked.
 * THE TWO DIVISORS ARE DIFFERENT ON PURPOSE: hours average over the WHOLE rotation (`weeklyHours`, not
 * recomputed here, so the page states hours one way); days worked over the WORKING lines only (invariant 7),
 * since a cover week does not record WHICH days — as the owner's 4.2 was derived
 * (`link-designer-default-targets.js`). Both named on screen.
 * A COVER week shows the contracted week marked `assumed`, its days `null` (unknown, not none). An UNREADABLE
 * duty is counted; a LONE SPARE day is a floor (`loneSpare`).
 * @param {Record<string, any>} patterns
 * @param {number} [rotatingLines]
 * @returns {{rows: Array<{pos: number, exSundayMinutes: number, allMinutes: number,
 *            days: number|null, assumed: boolean, unreadable: number, loneSpare: number, unfilled: boolean}>,
 *            daysAverage: number|null, daysLines: number, daysPartial: boolean}}  daysPartial — a counted line's days are a
 *            floor (a lone spare day, an unreadable duty), so the average is not exact
 */
export function lineTotals(patterns, rotatingLines = ROTATING_LINES) {
    const rows = [];
    let daysTotal = 0, daysLines = 0, daysPartial = false;
    const contractedMin = CONTRACTED_HOURS_PER_WEEK * 60;

    for (let w = 1; w <= rotatingLines; w++) {
        const row = /** @type {Record<string, any>} */ (patterns)?.[String(w)] || {};
        let exSundayMinutes = 0, allMinutes = 0, days = 0, unreadable = 0, loneSpare = 0;
        let timed = false, hasWork = false;
        for (const d of DAYS) {
            const shift = row[d];
            if (shift === 'SPARE' && d !== 'sun') { loneSpare++; hasWork = true; continue; }
            if (isRest(shift) || shift === 'SPARE') continue;
            hasWork = true;
            const m = dutyMinutes(shift);
            if (m === null) { unreadable++; continue; }
            timed = true;
            allMinutes += m;
            // Sunday is not contracted, so it is outside the Mon–Sat figure AND outside the days
            // count — the same exclusion the hours row has always made, applied to both columns.
            if (d !== 'sun') { exSundayMinutes += m; days++; }
        }
        const assumed = isCoverWeek(row);
        if (assumed) {
            // `allMinutes` here is a timed RDW Sunday, if the cover week has one — real hours on top. An UNREADABLE
            // Sunday is counted like any other, never zeroed: the with-Sundays figure is then a floor, and the grid says
            // so (a hard-coded 0 would claim an exact figure).
            rows.push({ pos: w, exSundayMinutes: contractedMin, allMinutes: contractedMin + allMinutes,
                days: null, assumed: true, unreadable, loneSpare: 0, unfilled: false });
            continue;
        }
        if (timed) { daysTotal += days; daysLines++; if (unreadable || loneSpare) daysPartial = true; }
        rows.push({ pos: w, exSundayMinutes, allMinutes, days,
            assumed: false, unreadable, loneSpare, unfilled: !hasWork });
    }

    return {
        rows,
        // null, never 0 — "0 days a week" about a design nobody has filled in reads as a finding.
        daysAverage: daysLines ? Math.round((daysTotal / daysLines) * 100) / 100 : null,
        daysLines,
        // A COUNTED line whose days are a floor is averaged as if exact ("3" where it works 4), which the per-line cell's
        // "+" says it is not. A line left out for having no readable time is not: the divisor names the lines counted.
        daysPartial,
    };
}

/**
 * Count early/late/spare/night/rd per day across all positions.
 * @param {Object} patterns - { "1".."N": { sun..sat } }
 * @param {number} totalPos
 */
export function calcCoverage(patterns, totalPos = ROTATING_LINES) {
    /** @type {Record<string, any>} */
    const cov = {};
    for (const d of DAYS) cov[d] = { early: 0, late: 0, spare: 0, night: 0, rd: 0 };
    for (let pos = 1; pos <= totalPos; pos++) {
        const p = /** @type {Record<string, any>} */ (patterns)[String(pos)];
        for (const d of DAYS) {
            const type = classifyShift(p ? (p[d] ?? 'RD') : 'RD');
            cov[d][type]++;
        }
    }
    return cov;
}

/**
 * Day class for staffing targets: Saturdays and Sundays have their own times and headcounts.
 * @param {string} d - day key from DAYS
 * @returns {'weekday'|'sat'|'sun'}
 */
export function dayClass(d) {
    return d === 'sun' ? 'sun' : d === 'sat' ? 'sat' : 'weekday';
}

/** Each day class (`dayClass`) as a reader names it — the generator's count boxes and the Build press's refusal. */
export const DAY_CLASS_NAME = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({ weekday: 'Mon–Fri', sat: 'Saturday', sun: 'Sunday' }));

/**
 * On-duty headcount per hour per day; spare positions counted separately. A duty past midnight counts on BOTH
 * days (wrapping Sat → Sun) — legacy/imported data only.
 * @param {Object} patterns - { "1".."N": { sun..sat } }
 * @param {number} [totalPos=ROTATING_LINES]
 * @returns {Object.<string,{hours:number[], spare:number}>} keyed by day
 */
export function calcHourlyCoverage(patterns, totalPos = ROTATING_LINES) {
    const out = /** @type {Object.<string,{hours:number[], spare:number}>} */ ({});
    for (const d of DAYS) out[d] = { hours: new Array(24).fill(0), spare: 0 };
    for (let pos = 1; pos <= totalPos; pos++) {
        const p = /** @type {Record<string, any>} */ (patterns)[String(pos)];
        if (!p) continue;
        for (const [i, d] of DAYS.entries()) {
            const s = p[d];
            if (isRest(s)) continue;
            if (s === 'SPARE') { out[d].spare++; continue; }
            const st = startMinutes(s);
            const en = endMinutesAbs(s);
            if (st === null || en === null) continue;
            for (let h = 0; h < 24; h++) {
                if (st < (h + 1) * 60 && en > h * 60) out[d].hours[h]++;
            }
            if (en > 24 * 60) {
                const spill = en - 24 * 60;
                const next = DAYS[(i + 1) % DAYS.length];
                for (let h = 0; h < 24 && spill > h * 60; h++) out[next].hours[h]++;
            }
        }
    }
    return out;
}

/**
 * The rest between two duties in minutes; null when either has no readable time. `endMinutesAbs`, never
 * `endMinutes`. The ONE reading of a turnaround (`runDesignChecks`, the generator's rest repair,
 * `link-designer-adjacency.js`).
 * @param {string} from @param {string} to
 * @returns {number|null}
 */
export function restBetween(from, to) {
    const end = endMinutesAbs(from), start = startMinutes(to);
    if (end === null || start === null) return null;
    return (24 * 60 - end) + start;
}

/**
 * Quality checks for the rotating link. Staff work line w then w+1 (wrapping), so quality lives BETWEEN rows
 * too: a weekend is Sat of w + Sun of w+1.
 * @param {Object} patterns - { "1".."N": { sun..sat } }
 * @param {number} [rotatingLines=ROTATING_LINES] - every line rotates
 * @returns {{
 *   weekendsOff: number, weekendsOffPct: number, totalWeeks: number,
 *   unfilledLines: number[],
 *   turnarounds: Array<{fromLine:number, fromDay:string, fromShift:string,
 *                       toLine:number, toDay:string, toShift:string, restMinutes:number}>,
 *   longestStretch: number,
 *   balance: { early:number, late:number, spare:number, worked:number, coverWeeks:number }
 * }}
 */
export function runDesignChecks(patterns, rotatingLines = ROTATING_LINES) {
    const shiftAt = (/** @type {any} */ w, /** @type {any} */ d) => /** @type {Record<string, any>} */ (patterns)[String(w)]?.[d] ?? 'RD';

    // One person's journey through the whole rotation, day by day.
    const seq = [];
    for (let w = 1; w <= rotatingLines; w++) {
        for (const d of DAYS) seq.push({ line: w, day: d, shift: shiftAt(w, d) });
    }
    const N = seq.length;

    // Unfilled lines: everyone passes through every line, so an all-rest line is an incomplete line,
    // not a "vacant" one. The link can't be authorised until all of them are filled.
    const unfilledLines = [];
    for (let w = 1; w <= rotatingLines; w++) {
        if (DAYS.every(d => isRest(shiftAt(w, d)))) unfilledLines.push(w);
    }

    // Full weekends off: Sat of week w + Sun of week w+1 both rest days.
    let weekendsOff = 0;
    for (let w = 1; w <= rotatingLines; w++) {
        const nextW = (w % rotatingLines) + 1;
        if (isRest(shiftAt(w, 'sat')) && isRest(shiftAt(nextW, 'sun'))) weekendsOff++;
    }

    // Short turnarounds: under MIN_REST_MINUTES from one timed shift's end to the next's start
    // (SPARE has no times, skip) — `restBetween`, so a duty running past midnight eats into the
    // rest it is followed by instead of being credited with a phantom extra day of it.
    const turnarounds = [];
    for (let t = 0; t < N; t++) {
        const a = seq[t], b = seq[(t + 1) % N];
        const rest = restBetween(a.shift, b.shift);
        if (rest === null) continue;
        if (rest < MIN_REST_MINUTES) {
            turnarounds.push({
                fromLine: a.line, fromDay: a.day, fromShift: a.shift,
                toLine: b.line, toDay: b.day, toShift: b.shift,
                restMinutes: rest,
            });
        }
    }

    // Longest run of consecutive worked days around the circular rotation — the WORST CASE a spare
    // week can be arranged into, never a spare week counted as seven (worstCaseWorkedRun).
    const longestStretch = worstCaseWorkedRun(seq);

    // Early/late/spare balance across the worked days: a COVER WEEK is its SPARE_WORKED_DAYS duties, as everywhere else.

    const cover = new Set(Array.from({ length: rotatingLines }, (_, i) => i + 1).filter(w => isCoverWeek(/** @type {any} */ (patterns)[String(w)])));
    const balance = { early: 0, late: 0, spare: cover.size * SPARE_WORKED_DAYS, worked: cover.size * SPARE_WORKED_DAYS, coverWeeks: cover.size };
    for (const s of seq) {
        const type = classifyShift(s.shift);
        if (type === 'rd' || (type === 'spare' && cover.has(s.line))) continue;
        balance.worked++;
        if (type === 'early') balance.early++;
        else if (type === 'spare') balance.spare++;
        else balance.late++; // night folds into late here — defensive only, CEAs have no nights
    }

    return { weekendsOff, weekendsOffPct: Math.round(weekendsOff / rotatingLines * 100), totalWeeks: rotatingLines, unfilledLines, turnarounds, longestStretch, balance };
}

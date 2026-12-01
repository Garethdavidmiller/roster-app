// @ts-check
/**
 * link-designer-seed.js — the generator's TARGET SEED: read the roster people actually work, and produce the shift-slot
 * targets the auto-generator starts from.
 *
 * Its own module so it can be unit-tested: in the coordinator only an e2e could reach it, and a unit test would have
 * been checking its own copy.
 *
 * ── THE RULE: THE SEED SAMPLES EXACTLY WHAT THE DESIGN REPRESENTS ──────────────────────────────
 *
 * It was once sampled from the main roster plus only the bilingual weeks two members happened to sit on, missing the
 * bilingual SPARE weeks — so the seeded spare count came back two whole lines short. Silent, because the per-shift
 * daily headcounts (the part anyone looks at) were right; nothing displays the count of whole spare LINES beside its
 * expected value.
 *
 * A design REPRESENTS the CEA/main roster WIDENED, excluding the bilingual roster entirely — its lines, shift times and
 * work (owner, Aug 2026). So the seed reads the main cycle and nothing else; adding bilingual weeks back would seed ten
 * shift times no CEA line works. The design's length does not matter here: the SLOTS are an observation about the
 * roster.
 *
 * ── THE CYCLE LENGTH IS READ, NEVER WRITTEN ────────────────────────────────────────────────────
 *
 * A hardcoded length beside `CONFIG.MAIN_ROSTER_WEEKS` would, if the roster changed length, sample a prefix of it —
 * under-counting slots and spare lines silently. The length is READ from CONFIG and a test pins that it is.
 *
 * ── THE ONE DESIGN DECISION ────────────────────────────────────────────────────────────────────
 *
 * `buildRosterTargets` takes its sources as an argument, defaulting to `rosterSeedLines()`: which LINES are sampled and
 * what is COUNTED are separately testable, while the default is the real roster, so a whole test runs what the page
 * runs, not a fixture. Injecting from the call site instead would move source selection back out of reach.
 */

import { CONFIG, weeklyRoster } from './roster-data.js';
import { DAYS, dayClass, isCoverWeek } from './link-designer-design.js';

/** Values that mean "this line is not working a timed duty on this day". */
const NOT_A_DUTY = new Set(['RD', 'OFF', 'SPARE']);

/**
 * The roster lines the seed samples: the WHOLE main cycle, and only that — sampling the weeks people happen to sit on
 * is a fact about staffing, not the roster's shape, and the design excludes the bilingual roster. Length from CONFIG,
 * so a cycle changing length cannot leave this reading a prefix.
 * @returns {Array<Record<string, string>|undefined>} one entry per line, in cycle order
 */
export function rosterSeedLines() {
    const main = /** @type {Record<number, any>} */ (weeklyRoster);
    const out = [];
    for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS; w++) out.push(main[w]);
    return out;
}

/**
 * Build the generator's target table from roster lines: one slot per distinct shift time (the whole "HH:MM-HH:MM", so
 * two duties sharing a start are two slots), with Mon–Fri / Sat / Sun headcounts, plus the count of whole SPARE lines.
 *
 * **The weekday figure is the BUSIEST Mon–Fri day for that time, not the average.** Some shifts run only Tue/Thu/Fri,
 * and the generator staffs all five weekdays at that level — deliberate, as under-staffing a day is the worse error,
 * which is why the column header says `busiest day`.
 *
 * **Spare is counted in whole LINES, never per day.** A spare line is cover for the week, and the real roster has no
 * scattered spare days; counting days and dividing gives the right total from the wrong model.
 *
 * **The seed carries no uplift.** An extra cover week was once added to relieve an FF11 finding whose real cause was
 * the line-order optimiser CLUSTERING cover weeks; with that fixed, the uplift went (owner, Aug 2026). The constant is
 * gone, not left at zero — a dormant knob is the `SOFT_DELETE_RETENTION_DAYS` mistake — and a designer wanting another
 * spare week types it into the box.
 * @param {Array<Record<string, string>|undefined>} [sources] roster lines; defaults to the real roster
 * @returns {{ slots: Array<{time: string, weekday: number, sat: number, sun: number}>, spareLines: number }}
 */
export function buildRosterTargets(sources = rosterSeedLines()) {
    const weekdays = DAYS.filter(d => dayClass(d) === 'weekday');

    /** @type {Record<string, Record<string, number>>} */
    const perDay = {};
    for (const src of sources) {
        for (const d of DAYS) {
            const s = src?.[d];
            if (!s || NOT_A_DUTY.has(s)) continue;
            perDay[s] = perDay[s] || /** @type {Record<string, number>} */ (
                Object.fromEntries(DAYS.map(x => [x, 0])));
            perDay[s][d]++;
        }
    }

    const slots = Object.keys(perDay).sort().map(time => ({
        time,
        weekday: Math.max(...weekdays.map(d => perDay[time][d])),
        sat:     perDay[time].sat,
        sun:     perDay[time].sun,
    }));

    // Every cover-week source line is one spare WEEK. A cover week is SPARE Monday to Saturday whatever its Sunday
    // (`isCoverWeek`, the one rule the hours, per-line totals and contracted-days ceiling read); a worked Sunday on one
    // is counted above as a Sunday duty, on top of the week's cover.
    const spareLines = sources.filter(src => isCoverWeek(src)).length;

    return { slots, spareLines };
}

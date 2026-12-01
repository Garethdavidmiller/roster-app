// @ts-check
/**
 * link-designer-compare-analysis.js — what the difference between two Link Designer designs MEANS, for compare mode.
 * Pure: no DOM, no Firebase. `link-designer-compare.js` renders it; `link-designer-compare-analysis.test.mjs` pins it.
 *
 * The two reasons anybody compares proposals — cover against the service, and fatigue findings — are what the grids'
 * cell diff and the headline strip do not show; this module answers them for both designs.
 *
 * ── FOUR RULES AN EDIT CAN BREAK ────────────────────────────────────────────────────────────────
 *
 * 1. **Every figure comes from the function the single-design card calls, called the same way.** `summariseDemand` with
 *    the design's OWN window, `peakHours` on the same profile, `assessHardLimits`, `assessFatigue` — or the two views
 *    report one design differently seconds apart.
 * 2. **It scores nothing and picks no winner.** Each row is `A → B`. A factor is PRESENT, STANDING or CLEAR, never good
 *    or bad, and no count becomes a verdict.
 * 3. **An unchanged figure is still reported.** "The same in both" and "not measured" must never look alike — the app's
 *    most repeated defect. Fatigue factors that read the same are COUNTED, and those present in both are NAMED: a
 *    factor both designs carry is exactly what a comparing reader could miss.
 * 4. **Each design is read against its own window**, and the result says when the two differ: compare diffs cells, not
 *    windows, and the uncovered-hours figure is where different spans would otherwise hide.
 */
import { ROTATING_LINES } from './link-designer-design.js';
import { windowsDiffer } from './link-designer-window.js';
import { DEC_2026_DEMAND, DAY_CLASSES, peakHours } from './link-designer-demand.js';
import { analyse } from './link-designer-analyse.js';

/** The five days the weekday demand class stands for. */
const WEEKDAYS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri']);

/**
 * @typedef {{ status: string, value: any }} Reading
 * @typedef {{ code: string, title: string, family: string, confirm: boolean, threshold?: number|string,
 *             a: Reading, b: Reading }} FactorChange
 */

/**
 * What the difference between two designs means.
 *
 * @param {{ patterns: Record<string, any>, window?: any }} a  the ACTIVE design
 * @param {{ patterns: Record<string, any>, window?: any }} b  the one it is compared with
 * @param {{ lines?: number }} [opts]
 */
export function compareDesigns(a, b, { lines = ROTATING_LINES } = {}) {
    // The panels' own reading of each design (link-designer-analyse.js), so the comparison and the single-design cards are
    // one computation, not two that could disagree.
    const ra = analyse(a, lines), rb = analyse(b, lines);
    const sa = ra.service, sb = rb.service;

    // THE BUSIEST HOUR OF EACH DAY CLASS, BY TRAIN LENGTH — the heat map demand row's measure — taken from the profile,
    // so both designs are asked about the same hour. A class with no busiest hour is left out, not invented.
    //
    // THE WEEKDAY CLASS IS FIVE DAYS OF COVER, NOT ONE. `DAY_CLASSES` names Monday as the weekday representative, right
    // for the DEMAND profile (the timetable is the same Mon–Fri) and wrong for a design's cover, which varies by day:
    // Monday's cover labelled Mon–Fri read a design bare at 17:00 on a Friday as fully staffed. The figure is the
    // FEWEST on duty on any weekday, and `where` names the day(s).
    const busiest = [];
    for (const { cls, day, label } of DAY_CLASSES) {
        const hour = peakHours(DEC_2026_DEMAND, cls).byCars;
        if (hour === null) continue;
        const days = cls === 'weekday' ? WEEKDAYS : [day];
        const fewest = (/** @type {any} */ hourly) => {
            const on = days.map(d => ({ d, n: hourly?.[d]?.hours?.[hour] ?? 0 }));
            const n = Math.min(...on.map(x => x.n));
            return { n, where: on.filter(x => x.n === n).map(x => x.d) };
        };
        const fa = fewest(sa.hourly), fb = fewest(sb.hourly);
        busiest.push({ cls, label, hour, a: fa.n, b: fb.n,
            fewestOn: { a: fa.where, b: fb.where }, days: days.length });
    }

    const uncovered = (/** @type {ReturnType<typeof import('./link-designer-demand.js').summariseDemand>} */ sum) =>
        ({ hours: sum.uncovered.length, cars: sum.uncoveredCars, where: sum.uncovered });

    // Hard limits, check by check. Both designs run the same list, so the ids pair up; a check only
    // one side reports (an empty design reports `unknown`) is still shown, with the other side blank.
    const la = ra.limits, lb = rb.limits;
    const ids = [...new Set([...la.checks.map(c => c.id), ...lb.checks.map(c => c.id)])];
    const limits = ids.map((id) => {
        const x = la.checks.find(c => c.id === id), y = lb.checks.find(c => c.id === id);
        return {
            id, title: (x ?? y)?.title ?? id,
            a: x ? { status: x.status, value: x.value } : null,
            b: y ? { status: y.status, value: y.value } : null,
        };
    });

    // Fatigue, factor by factor. A factor CHANGES when its status or its value moves; the rest are
    // counted, and those present in BOTH are named (rule 3).
    const fa = ra.fatigue, fb = rb.fatigue;
    // Paired on code AND title, never code alone: MRSF is four rows under one code, and a Map keyed on
    // the code keeps only the last, so each MRSF row in A would be compared with B's last.
    const key = (/** @type {{code: string, title: string}} */ r) => `${r.code}|${r.title}`;
    const byCode = new Map(fb.results.map(r => [key(r), r]));
    /** @type {FactorChange[]} */
    const changed = [];
    /** @type {Array<{code: string, title: string, confirm: boolean}>} */
    const presentInBoth = [];
    let unchanged = 0;
    for (const r of fa.results) {
        const o = byCode.get(key(r));
        if (!o) continue;
        // Present on both sides is named whatever the figures — asked BEFORE the same-reading test, or a factor both
        // carry at different values is never listed as carried by both. It keeps the caveat: a factor still to confirm
        // must not read here as a bare finding when the Design checks card qualifies it.
        if (r.status === 'present' && o.status === 'present') presentInBoth.push({ code: r.code, title: r.title, confirm: Boolean(r.confirm || o.confirm) });
        const same = r.status === o.status && String(r.value ?? '') === String(o.value ?? '');
        if (same) { unchanged++; continue; }
        // The CAVEATS travel with the reading: without them a to-be-confirmed factor read as bare fact and a figure
        // lost the threshold it is measured against — the same finding stated more strongly than the Design checks card
        // states it.
        changed.push({ code: r.code, title: r.title, family: r.family,
            confirm: Boolean(r.confirm || o.confirm), threshold: r.threshold ?? o.threshold,
            a: { status: r.status, value: r.value }, b: { status: o.status, value: o.value } });
    }

    return {
        windowsDiffer: windowsDiffer(a.window, b.window),
        service: { uncovered: { a: uncovered(sa.sum), b: uncovered(sb.sum) }, busiest },
        limits,
        fatigue: { present: { a: fa.present, b: fb.present }, changed, presentInBoth, unchanged,
            // Either side's hours being a floor makes every hours comparison a floor (spare weeks).
            hoursAreFloor: Boolean(fa.hoursAreFloor || fb.hoursAreFloor) },
    };
}

// @ts-check
/**
 * trains-stations.js — PURE: the timetable seen from a STATION, not from the end of the line.
 *
 * Staff are asked "how do I get to Gerrards Cross?", not "what is the 10:10's terminus?", so every figure
 * here is about one station: trains a day, trains an hour in the daytime (`PATTERN_HOURS` — never "off-peak",
 * a fare at a ticket office), the minutes past the hour, the fastest journey, the first and last train. This
 * module computes them; the page renders.
 *
 * ── WHAT IS KNOWN, AND WHAT IS NOT YET ─────────────────────────────────────────────────────────
 * Every train carries its stops (`row[4]`), from Chiltern's printed timetables. A source without them
 * (build.py's fallback: the Marylebone time and the far end only) reports a December figure only where it is
 * known WITHOUT them: a train calls where it ends and, on a line that runs on (`LINES`, trains-change.js), at
 * the line's stations before its end (owner fact). A station is "knowable" when every one of today's trains
 * calling there ends there or further along its line; elsewhere December is `null` and the page says it is
 * waiting — a short count presented as the service is what this rule prevents.
 *
 * ── EVERY TIME IS WHERE THE PASSENGER GETS ON ──────────────────────────────────────────────────
 * Going there, that is Marylebone. Coming back, it is the station on the card (`boardingTime`), with the time
 * into Marylebone as small print — measured at Marylebone, a train that left Banbury ten minutes sooner read
 * "No change". Journey minutes are measured between the two ends either way, and need the train's stops.
 *
 * ── WHICH TRAIN IS WHICH, SEEN FROM HERE ────────────────────────────────────────────────────────
 * A train is its SLOT, paired at Marylebone (trains-change.js); a card re-pairs only on the books' evidence —
 * pairs crossing where the passenger gets on (`uncross`), one slot's two weekday versions on two routes
 * (`foldVariantsAt`) — and time alone never makes two trains one.
 *
 * ── ONE REAL DAY ────────────────────────────────────────────────────────────────────────────────
 * Every COUNT is of one real day — a weekday's is a Tuesday's — and where the weekdays disagree a card names
 * the days its figures are true of (`dayScope`; trains-weekdays.js says why). The card's sentence and its
 * words: trains-verdict.js.
 */

import { serviceMinutes, alignTimes, compareRoutes, foldWeekdayVariants, foldVariantsAt, restatePair, routeKey, LINES, lineDepth, PATTERN_HOURS, MAX_SHIFT_MIN } from './trains-change.js';
import { STATION_ORDER } from './trains-data.js';
import { REAL_DAY, WEEKDAYS, aRealDay, runsOn, onWeekday, weekdayGroups, weekdayWords, daysCode } from './trains-weekdays.js';
import { verdictFor } from './trains-verdict.js';

/** @typedef {import('./trains-change.js').TrainRow} TrainRow */
/** @typedef {import('./trains-change.js').PairedTrain} PairedTrain */
/** @typedef {import('./trains-weekdays.js').Weekday} Weekday */
/** @typedef {import('./trains-verdict.js').Verdict} Verdict */

/**
 * @typedef {object} StationSummary
 * @property {number} total        trains in the day
 * @property {number[]} hourCounts trains in each daytime hour (PATTERN_HOURS), first hour first
 * @property {number} daytime      trains in the daytime window altogether
 * @property {[number, number]} hourRange  the fewest and most in any daytime hour (an average hid the 1s)
 * @property {number|null} typical the trains in a TYPICAL daytime hour — a count MOST of the hours share —
 *                                 or null when no count does (`rateWords` then gives the range); never
 *                                 a tie's higher count, which made 3, 3, 2, 2, 1, 1 "usually 3"
 * @property {number[]} minutes    minutes past the hour, at the boarding station, that repeat in most daytime hours
 * @property {number|null} fastest quickest journey in minutes, or null when no train's stop times are known
 * @property {string|null} first   first train of the railway day, at the boarding station
 * @property {string|null} last    last train of the railway day, at the boarding station
 */

/**
 * When a passenger gets on (see the header): leaving, the Marylebone time; coming back, the departure
 * from `crs`, or the Marylebone time when its stops are not known.
 * @param {TrainRow} row
 * @param {string} crs
 * @param {'dep'|'arr'} dir
 * @returns {string}
 */
export function boardingTime(row, crs, dir) {
    if (dir === 'dep') return row[0];
    return parseStops(row).find(s => s.crs === crs)?.time ?? row[0];
}

/** Each stops field read once (`parseStops`) — re-reading them was most of the headlines' time. Keyed by
 *  the string, so a row edited in place is never answered from old stops; frozen, as the answer is shared. */
const STOPS_READ = /** @type {Map<string, ReadonlyArray<Readonly<{ crs: string, time: string }>>>} */ (new Map());

/**
 * A row's stops as `[{ crs, time }]`. Empty when they are not known. Read-only: the answer is shared.
 * @param {TrainRow} row
 * @returns {ReadonlyArray<Readonly<{ crs: string, time: string }>>}
 */
export function parseStops(row) {
    const s = row[4] ?? '';
    if (!s) return [];
    let read = STOPS_READ.get(s);
    if (!read) {
        read = Object.freeze(s.split(' ').map(t => Object.freeze({ crs: t.slice(0, 3), time: `${t.slice(3, 5)}:${t.slice(5, 7)}` })));
        STOPS_READ.set(s, read);
    }
    return read;
}

/** @param {TrainRow} row */
export const stopsKnown = (row) => !!row[4];

/**
 * The stations a row calls at, beyond Marylebone. Known stops when the row has them; otherwise only
 * what can be inferred (see the header): where it ends, and the earlier stations of its line.
 * @param {TrainRow} row
 * @returns {string[]}
 */
export function callsOf(row) {
    if (stopsKnown(row)) return parseStops(row).map(s => s.crs);
    const line = lineOf(row[1]);
    if (!line) return [row[1]];
    return [line.station, ...line.onward.map(o => o.station)].slice(0, lineDepth(row[1]) + 1);
}

/**
 * The line a station belongs to, as its own station or an onward stop — or undefined.
 * @param {string} crs
 */
export function lineOf(crs) {
    return Object.values(LINES).find(l => l.station === crs || l.onward.some(o => o.station === crs));
}

/**
 * The trains that call at `crs`.
 * @param {TrainRow[]} rows
 * @param {string} crs
 * @returns {TrainRow[]}
 */
export const callingAt = (rows, crs) => rows.filter(r => callsOf(r).includes(crs));

/**
 * The trains whose far end is `crs`. December knows these without any stops, which is why a
 * station most trains run through can still compare them.
 * @param {TrainRow[]} rows
 * @param {string} crs
 * @returns {TrainRow[]}
 */
export const endingAt = (rows, crs) => rows.filter(r => r[1] === crs);

/**
 * Whether a December figure for `crs` can be trusted although December's stops are missing: every
 * one of TODAY's trains calling there either ends there or ends further along the same line.
 * @param {TrainRow[]} nowRows   today's trains, same day and direction
 * @param {string} crs
 * @returns {boolean}
 */
export function knowableWithoutStops(nowRows, crs) {
    const line = lineOf(crs);
    return callingAt(nowRows, crs).every(r =>
        r[1] === crs || (!!line && lineOf(r[1]) === line && lineDepth(r[1]) > lineDepth(crs)));
}

/**
 * Whether December can be answered for `crs` at all: every December train's stops are known, or the
 * station is knowable without them.
 * @param {TrainRow[]} nowRows
 * @param {TrainRow[]} decRows
 * @param {string} crs
 */
export function decemberKnown(nowRows, decRows, crs) {
    return decRows.every(stopsKnown) || knowableWithoutStops(nowRows, crs);
}

/**
 * One station's figures for one timetable.
 * @param {TrainRow[]} rows
 * @param {string} crs
 * @param {'dep'|'arr'} dir
 * @returns {StationSummary}
 */
export function summarise(rows, crs, dir) {
    const at = (/** @type {TrainRow} */ r) => boardingTime(r, crs, dir);
    const here = callingAt(aRealDay(rows), crs).sort((a, b) => serviceMinutes(at(a)) - serviceMinutes(at(b)));
    const hours = PATTERN_HOURS.to - PATTERN_HOURS.from;
    const hourOf = (/** @type {TrainRow} */ r) => Number(at(r).slice(0, 2));
    const inWindow = here.filter((r) => hourOf(r) >= PATTERN_HOURS.from && hourOf(r) < PATTERN_HOURS.to);
    /** @type {Map<number, Set<number>>} */
    const seen = new Map();
    for (const r of inWindow) {
        const m = Number(at(r).slice(3, 5));
        if (!seen.has(m)) seen.set(m, new Set());
        /** @type {Set<number>} */ (seen.get(m)).add(hourOf(r));
    }
    const need = Math.floor(hours / 2) + 1;
    const hourCounts = Array.from({ length: hours }, (_, i) => inWindow.filter(r => hourOf(r) === PATTERN_HOURS.from + i).length);
    /** @type {Map<number, number>} */
    const freq = new Map();
    for (const n of hourCounts) freq.set(n, (freq.get(n) ?? 0) + 1);
    // TYPICAL means most of the hours: a count only half of them share is not what a passenger meets.
    const [mode, times] = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
    const typical = times > hours / 2 ? mode : null;
    const minutes = [...seen.entries()].filter(([, hs]) => hs.size >= need).map(([m]) => m).sort((a, b) => a - b);
    const journeys = here.flatMap((r) => {
        const stop = parseStops(r).find(s => s.crs === crs);
        if (!stop) return [];
        const a = serviceMinutes(r[0]), b = serviceMinutes(stop.time);
        return [dir === 'dep' ? b - a : a - b];
    }).filter(n => n > 0);
    return {
        total: here.length,
        hourCounts,
        daytime: inWindow.length,
        hourRange: [Math.min(...hourCounts), Math.max(...hourCounts)],
        typical,
        minutes,
        fastest: journeys.length ? Math.min(...journeys) : null,
        first: here.length ? at(here[0]) : null,
        last: here.length ? at(here[here.length - 1]) : null,
    };
}

/**
 * The station, before and after. `dec` is null when December cannot be answered yet (the header).
 * `ending` is the fallback for a station most trains run THROUGH: the trains ending here need no stops, and
 * at Oxford or High Wycombe they are most of the service, so they are never hidden with the through trains
 * (owner, 7 Oct 2026); `through` counts the callers that run on, which the card says it is NOT comparing.
 * @param {TrainRow[]} nowRows
 * @param {TrainRow[]} decRows
 * @param {string} crs
 * @param {'dep'|'arr'} dir
 * @param {{ change?: string|null, started?: boolean }} [when] the change date (ISO) the verdict names, and
 *   whether it has come. Every date the page shows is derived from the data module, never typed.
 * @returns {{ crs: string, now: StationSummary, dec: StationSummary|null, trains: PairedTrain[]|null,
 *   ending: { now: StationSummary, dec: StationSummary, trains: PairedTrain[], through: number }|null,
 *   others: OtherDays[], verdict: Verdict }}
 *   others — the weekdays whose figures are not the real day's, for the card's small print (often empty)
 */
export function stationView(nowRows, decRows, crs, dir, when = {}) {
    const now = summarise(nowRows, crs, dir);
    const byTime = (/** @type {TrainRow[]} */ rs) => [...rs].sort((a, b) => serviceMinutes(a[0]) - serviceMinutes(b[0]));
    if (decemberKnown(nowRows, decRows, crs)) {
        const dec = summarise(decRows, crs, dir);
        const trains = stationTrains(nowRows, decRows, crs, dir);
        const scope = dayScope(nowRows, decRows, crs, dir);
        return { crs, now, dec, trains, ending: null, others: scope.others,
            verdict: verdictFor(now, dec, trains, dir, { ...when, days: scope.days, others: scope.others }) };
    }
    const eNow = endingAt(nowRows, crs), eDec = endingAt(decRows, crs);
    if (!eNow.length && !eDec.length) return { crs, now, dec: null, trains: null, ending: null, others: [], verdict: verdictFor(now, null, null, dir, when) };
    // As the rest of the card: one real day's count, a Monday-and-Friday train folded onto its
    // Tuesday-to-Thursday partner's December time (`foldWeekdayVariants`) — unfolded, one train's two
    // versions were two trains and one "no longer ran". Kept for books that may not carry every stop.
    const endNow = summarise(eNow, crs, dir);
    const ending = {
        now: endNow, dec: summarise(eDec, crs, dir),
        trains: foldWeekdayVariants(alignTimes(byTime(eNow), byTime(eDec))), through: now.total - endNow.total,
    };
    return { crs, now, dec: null, trains: null, ending, others: [], verdict: verdictFor(ending.now, ending.dec, ending.trains, dir, when) };
}

/**
 * @typedef {{ days: Weekday[], words: string, short: string, now: StationSummary, dec: StationSummary }} OtherDays
 *   one group of weekdays whose figures differ from the real day's: its days, in words ("Mondays and
 *   Fridays") and as small print ("Mon and Fri"), and its figures before and after the change
 */

/**
 * Which weekdays a station's figures are true of (see the header). Every figure the card shows is
 * compared, day by day: when they agree, `days` is null and nothing on the card changes; when they do
 * not, `days` names the real day's group ("Tuesday to Thursday") and `others` holds the rest.
 * @param {TrainRow[]} nowRows
 * @param {TrainRow[]} decRows
 * @param {string} crs
 * @param {'dep'|'arr'} dir
 * @returns {{ days: string|null, others: OtherDays[] }}
 */
function dayScope(nowRows, decRows, crs, dir) {
    const figures = (/** @type {TrainRow[]} */ rows) => {
        const s = summarise(rows, crs, dir);
        return [s.total, s.daytime, s.typical, s.hourRange, s.minutes, s.fastest, s.first, s.last];
    };
    const groups = weekdayGroups(nowRows, decRows, figures);
    if (groups.length < 2) return { days: null, others: [] };
    const real = groups.find(g => g.days.includes(REAL_DAY)) ?? groups[0];
    return {
        days: weekdayWords(real.days),
        others: groups.filter(g => g !== real).map(g => ({
            days: g.days, words: weekdayWords(g.days), short: weekdayWords(g.days, { short: true }),
            now: summarise(onWeekday(nowRows, g.days[0]), crs, dir), dec: summarise(onWeekday(decRows, g.days[0]), crs, dir),
        })),
    };
}

/**
 * @typedef {PairedTrain & { nowAt?: string, decAt?: string, nowIn?: string, decIn?: string, farShift?: number, atShift?: number, via?: string }} StationTrain
 *   nowAt / decAt — when the passenger gets on (`boardingTime`); coming back, nowIn / decIn are the
 *   times into Marylebone, for the small print. farShift — for a train kept at this station, how far
 *   the OTHER end moved (its arrival there going out, into Marylebone coming back), so a train that
 *   leaves on time but gets in later is not called "No change". atShift — for a train whose end
 *   moved, how far its time HERE moved too. via — the row's Aylesbury route ('A', 'H' or ''), so a
 *   card can tell an Amersham-line train from a via-Wycombe one
 */

/**
 * Every train that calls at `crs`, today and from the change, as ONE comparison seen from the station.
 * WHICH TRAIN BECOMES WHICH is decided once, for the whole line (`compareRoutes`), which the time lookup
 * reads too — never by time alone, or a card says "No longer runs" of a train the lookup retimed. Pairs
 * crossing at this station are swapped (`uncross`), and one slot's two weekday versions on two routes share
 * December's train here (`foldVariantsAt`).
 * Each pair is then read AT this station: 'passes' — it still runs but no longer stops here; 'calls' — it
 * ran, and now stops here. "Will stop running" and "New train" are kept for trains that really go or come.
 * Coming back, a retiming is measured at `crs` (the header says why).
 * @param {TrainRow[]} nowRows   one day and direction, every train
 * @param {TrainRow[]} decRows
 * @param {string} crs
 * @param {'dep'|'arr'} dir
 * @param {import('./trains-change.js').RouteChange[]} [routes]  `compareRoutes(nowRows, decRows)`, when the
 *   caller reads many stations of one day — it is the same for every station, and the slow part
 * @returns {StationTrain[]}  in boarding-time order
 */
export function stationTrains(nowRows, decRows, crs, dir, routes = compareRoutes(nowRows, decRows)) {
    const key = (/** @type {string} */ time, /** @type {string|undefined} */ end, /** @type {string} */ days = '') => `${time} ${end} ${days}`;
    const nowBy = new Map(nowRows.map(r => [key(r[0], r[1], r[3]), r]));
    const decBy = new Map(decRows.map(r => [key(r[0], r[1]), r]));          // a pair carries no December days
    const calls = (/** @type {TrainRow|undefined} */ r) => !!r && callsOf(r).includes(crs);
    // Whether December's train still runs on PAST this station: it calls somewhere today's reaches
    // only after it — going out, a later stop; coming back, an earlier one.
    const runsPast = (/** @type {TrainRow} */ n, /** @type {TrainRow} */ d) => {
        const a = callsOf(n), b = callsOf(d), i = a.indexOf(crs);
        return (dir === 'dep' ? a.slice(i + 1) : a.slice(0, i)).some(c => b.includes(c));
    };
    /** @type {{ t: PairedTrain, n: TrainRow|undefined, d: TrainRow|undefined }[]} */
    const pairs = [];
    for (const t of routes.flatMap(r => r.trains)) {
        if (t.kind === 'rerouted' && t.side === 'new') continue;               // its 'old' side carries both trains
        const n = t.now ? nowBy.get(key(t.now, t.nowTo, t.days)) : undefined;
        const d = t.dec ? decBy.get(key(t.dec, t.decTo)) : undefined;
        if (calls(n) || calls(d)) pairs.push({ t: { ...t }, n, d });
    }
    uncross(pairs, crs, dir);
    foldVariantsAt(pairs, decRows, calls, (r) => serviceMinutes(boardingTime(r, crs, dir)));
    /** @type {StationTrain[]} */
    const out = [];
    for (const { t, n, d } of pairs) {
        const nHere = calls(n), dHere = calls(d);
        /** @type {StationTrain} */
        const s = { ...t, via: (n ?? d)?.[2] ?? '' };
        // Gone from here: one that runs on past "no longer stops here" (the page's tip: it passes); one whose
        // end moved SHORT of here keeps its own words — "Will end at Birmingham Moor Street".
        if (nHere && !dHere) {
            const short = !!d && !!n && (s.kind === 'terminus' || s.kind === 'rerouted') && !runsPast(n, d);
            Object.assign(s, !d ? { kind: 'gone' } : short ? {} : { kind: 'passes' }, short ? { dec: null, shift: 0 } : { dec: null, decTo: undefined, shift: 0 });
        }
        if (!nHere && dHere) Object.assign(s, n ? { kind: 'calls' } : { kind: 'new' }, { now: null, nowTo: undefined, days: '', shift: 0 });
        if (s.now && n) s.nowAt = boardingTime(n, crs, dir);
        if (s.dec && d) s.decAt = boardingTime(d, crs, dir);
        if (dir === 'arr') {
            if (s.now) s.nowIn = s.now;
            if (s.dec) s.decIn = s.dec;
        }
        // A train whose far end moved can still have moved HERE, where the passenger stands.
        if ((s.kind === 'terminus' || s.kind === 'rerouted') && nHere && dHere && s.nowAt && s.decAt) {
            s.atShift = serviceMinutes(s.decAt) - serviceMinutes(s.nowAt);
        }
        const kept = s.kind === 'same' || s.kind === 'earlier' || s.kind === 'later';
        if (kept && n && d && s.nowAt && s.decAt) {
            // A kept train's retiming is measured where the passenger gets on…
            const shift = serviceMinutes(s.decAt) - serviceMinutes(s.nowAt);
            s.shift = shift;
            s.kind = shift === 0 ? 'same' : shift > 0 ? 'later' : 'earlier';
            // …and where it gets them to is the second thing they ask: "Same time, gets there 5 mins later".
            const end = (/** @type {TrainRow} */ r) => dir === 'dep' ? parseStops(r).find(x => x.crs === crs)?.time : r[0];
            const a = end(n), b = end(d);
            if (a && b) s.farShift = serviceMinutes(b) - serviceMinutes(a);
        }
        out.push(s);
    }
    // A December train is listed once: a Monday-and-Friday train and its partner fold onto ONE December
    // train, and where neither stopped here both read "Will stop here", counted twice.
    const listed = new Set(out.filter(s => s.kind !== 'calls' && s.dec).map(s => `${s.dec} ${s.decTo}`));
    const once = out.filter((s) => {
        if (s.kind !== 'calls') return true;
        const k = `${s.dec} ${s.decTo}`;
        if (listed.has(k)) return false;
        listed.add(k);
        return true;
    });
    // EVERY DECEMBER TRAIN ON EVERY WEEKDAY IT RUNS: one paired (`uncross`) with a Tue-to-Thu train is on no
    // row on a Monday or Friday, so on the days nothing carries it, it is a new train there.
    for (const d of decRows.filter(calls)) {
        const missing = WEEKDAYS.filter(w => runsOn(d[3], w) && !once.some(s => s.dec === d[0] && s.decTo === d[1] && runsOn(s.days, w)));
        if (missing.length) once.push({ now: null, dec: d[0], decTo: d[1], kind: 'new', shift: 0, days: daysCode(missing), via: d[2],
            decAt: boardingTime(d, crs, dir), ...(dir === 'arr' ? { decIn: d[0] } : {}) });
    }
    const at = (/** @type {StationTrain} */ s) => serviceMinutes(/** @type {string} */ (s.nowAt ?? s.decAt ?? s.now ?? s.dec));
    return once.sort((a, b) => at(a) - at(b));
}

/**
 * PAIRED AT MARYLEBONE, NEVER CROSSING AT THE STATION. The pairing is order-preserving at Marylebone, route
 * by route (`compareRoutes`); where two routes meet, two pairs can cross, and the card said "19 mins later"
 * of a train whose slot December fills six minutes on. So two trains that call here, on a day both run, and
 * cross here swap December partners. A swap never adds to the minutes moved and removes a crossing, so it
 * ends; the pair is then said as what it now is (`rerouted`). The lookup is timed at Marylebone and keeps its pairing.
 * @param {{ t: PairedTrain, n: TrainRow|undefined, d: TrainRow|undefined }[]} pairs  changed in place
 * @param {string} crs
 * @param {'dep'|'arr'} dir
 */
function uncross(pairs, crs, dir) {
    const here = (/** @type {TrainRow|undefined} */ r) => !!r && callsOf(r).includes(crs);
    const both = pairs.filter(p => here(p.n) && here(p.d));
    const at = (/** @type {TrainRow} */ r) => serviceMinutes(boardingTime(r, crs, dir));
    const together = (/** @type {string} */ a, /** @type {string} */ b) => WEEKDAYS.some(w => runsOn(a, w) && runsOn(b, w));
    // Aylesbury's two routes are two journeys (trains-change.js, "the route is part of where a train goes"):
    // a train via Amersham is never swapped onto one via High Wycombe, however the times fall.
    const via = (/** @type {TrainRow} */ r) => LINES[routeKey(r)]?.via ?? r[2];
    const cost = (/** @type {TrainRow} */ n, /** @type {TrainRow} */ d) => Math.abs(at(d) - at(n));
    /** @type {Set<typeof pairs[number]>} */
    const swapped = new Set();
    // Each swap takes away a crossing, so the bound is never met; it keeps a later edit from hanging.
    for (let guard = both.length * both.length; guard > 0; guard--) {
        // The crossing whose swap saves the most minutes first: a train crossed with two others is given the
        // partner that fits it best, and the other pairings are left as the line made them.
        const best = both.flatMap(p => both.flatMap(q => {
            const [pn, pd, qn, qd] = /** @type {TrainRow[]} */ ([p.n, p.d, q.n, q.d]);
            const crossed = together(p.t.days, q.t.days) && at(pn) < at(qn) && at(pd) > at(qd)
                && via(pn) === via(qd) && via(qn) === via(pd);
            return crossed ? [{ p, q, saves: cost(pn, pd) + cost(qn, qd) - cost(pn, qd) - cost(qn, pd) }] : [];
        })).sort((a, b) => b.saves - a.saves)[0];
        if (!best) break;
        const { p, q } = best;
        [p.d, q.d] = [q.d, p.d];
        swapped.add(p).add(q);
    }
    for (const p of swapped) restatePair(p);
}

/**
 * The stops a kept train gains and loses on the way — "it no longer stops at Kings Sutton" — which
 * where it ENDS does not say. Stations past either train's end are not listed: a train that runs
 * further, or ends sooner, says so in its own words.
 * @param {TrainRow} nowRow
 * @param {TrainRow} decRow
 * @returns {{ lost: string[], gained: string[] }}  station codes, in the order the train reaches them
 */
export function stopChanges(nowRow, decRow) {
    if (!stopsKnown(nowRow) || !stopsKnown(decRow)) return { lost: [], gained: [] };
    const a = callsOf(nowRow), b = callsOf(decRow);
    const rank = new Map(STATION_ORDER.map((c, i) => [c, i]));
    // A train's calls before the OTHER train's end: up to it where it stops there; where it only passes
    // it, up to the first call the books place beyond it; where it never gets that far, its own end.
    const before = (/** @type {string[]} */ calls, /** @type {string} */ end, /** @type {string} */ own) => {
        let i = calls.indexOf(end);
        const r = rank.get(end);
        if (i === -1 && r !== undefined) i = calls.findIndex(c => (rank.get(c) ?? -1) > r);
        if (i === -1) i = calls.indexOf(own);
        return calls.slice(0, Math.max(0, i));
    };
    return {
        lost: before(a, decRow[1], nowRow[1]).filter(c => !b.includes(c)),
        gained: before(b, nowRow[1], decRow[1]).filter(c => !a.includes(c)),
    };
}

/**
 * The stations staff are most likely to be asked about: the most trains calling today, busiest first.
 * @param {TrainRow[]} rows
 * @param {number} [n]
 * @returns {string[]}
 */
export function busiestStations(rows, n = 8) {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const r of aRealDay(rows)) for (const crs of callsOf(r)) counts.set(crs, (counts.get(crs) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([crs]) => crs);
}

/**
 * Other names a station goes by (National Rail's, the Rangers guide's), searched as well as the
 * printed one, which stays the name shown.
 */
const ALSO_KNOWN_AS = /** @type {Readonly<Record<string, readonly string[]>>} */ ({
    STY: ['Stratford-upon-Avon Parkway'],
});

/** Short forms people type for a word in a station's name, each standing for the printed word. */
const SHORT_FORMS = /** @type {Readonly<Record<string, readonly string[]>>} */ ({
    birmingham: ['bham', 'brum'], cross: ['x'], parkway: ['pkwy', 'pway', 'pky', 'pkway', 'prkwy'], junction: ['jn', 'jct'],
    great: ['gt'], street: ['st'], upon: ['on'],
});

/** A name or a query as the words a person types: lower case, "&" as "and", no apostrophes or hyphens. */
const words = (/** @type {string} */ s) => s.toLowerCase().replace(/&/g, ' and ').replace(/['’.]/g, '').split(/[\s-]+/).filter(Boolean);

/**
 * Stations whose name matches what was typed, the way people type one: "wyc", "moor st", "gerrards x",
 * "oxford pkwy", "bham", "chalfont latimer", "w ruislip", the initials "hw", or the three-letter code. Each
 * typed word must begin a word of the name (or a short form of it), in order. Ranked: the code, a name
 * starting like the query, a match anywhere, initials, any fragment — so "oxf" offers Oxford before Oxford
 * Parkway, and "ruis" both Ruislips. Never Marylebone: every journey here starts or ends there.
 * Equal matches put the name typed in full first, then the busier station (`prefer`), then the alphabet —
 * Enter opens the first, so "risborough" must not open Monks Risborough.
 * @param {Readonly<Record<string, string>>} stations
 * @param {string} typed
 * @param {number} [n]
 * @param {readonly string[]} [prefer]  station codes, most likely first — the page passes the busiest
 * @returns {string[]}
 */
export function matchStations(stations, typed, n = 6, prefer = []) {
    const q = typed.trim().toLowerCase();
    const qWords = words(q);
    // Nothing but punctuation is nothing typed: an empty word list "matches" every name.
    if (!qWords.length) return [];
    const compact = q.replace(/[^a-z]/g, '');
    /** @type {{ crs: string, name: string, rank: number, whole: boolean }[]} */
    const hits = [];
    /** How well one spelling of a station's name matches — the ladder below, or -1. */
    const rankOf = (/** @type {string} */ crs, /** @type {string} */ name) => {
        const tokens = words(name).map(w => [w, ...(SHORT_FORMS[w] ?? [])]);
        let at = 0, first = -1;
        const inOrder = qWords.every((qw) => {
            const i = tokens.findIndex((forms, k) => k >= at && forms.some(f => f.startsWith(qw)));
            if (i === -1) return false;
            if (first === -1) first = i;
            at = i + 1;
            return true;
        });
        const initials = tokens.reduce((acc, forms) => acc.flatMap(a => forms.map(f => a + f[0])), ['']);
        // The name with its spaces gone, in every short form: "snowhill", "moorst", "bhammoor".
        const runTogether = tokens.reduce((acc, forms) => acc.flatMap(a => forms.map(f => a + f.replace(/[^a-z]/g, ''))), ['']);
        const rank = crs.toLowerCase() === q ? 0
            : inOrder && first === 0 ? 1
            : inOrder ? 2
            : compact.length >= 2 && initials.includes(compact) ? 3
            : compact.length >= 4 && runTogether.some(f => f.includes(compact)) ? 4
            : q.length >= 3 && words(name).join(' ').includes(q) ? 4      // "hw" is in SmetHWick; a fragment needs three letters
            : -1;
        return rank;
    };
    for (const [crs, name] of Object.entries(stations)) {
        if (crs === 'MYB') continue;
        // The printed name and any other name the station goes by; the printed one is what is SHOWN.
        let rank = -1, whole = false;
        for (const known of [name, ...(ALSO_KNOWN_AS[crs] ?? [])]) {
            // Half a step behind the same match on a PRINTED name, so the town comes before the Parkway.
            const found = rankOf(crs, known);
            if (found < 0) continue;
            const r = found + (known === name ? 0 : 0.5);
            if (rank < 0 || r < rank) rank = r;
            if (words(known).join(' ') === qWords.join(' ')) whole = true;
        }
        if (rank >= 0) hits.push({ crs, name, rank, whole });
    }
    const order = new Map(prefer.map((c, i) => [c, i]));
    const busy = (/** @type {string} */ crs) => order.get(crs) ?? prefer.length;
    return hits.sort((a, b) => a.rank - b.rank || Number(b.whole) - Number(a.whole) || busy(a.crs) - busy(b.crs) || a.name.localeCompare(b.name))
        .slice(0, n).map(h => h.crs);
}

/**
 * The stations a TOWN's name alone names: "bicester" is Bicester North and Bicester Village, "birmingham"
 * Moor Street and Snow Hill. Typed as words, it begins two or more station names (or a name one goes by, or a
 * short form: "bham"), word for word — the last word may be half typed, "bic" — and is no station's whole
 * name ("aylesbury", or "ayl", opens Aylesbury). Ranked by how busy each is, "bicester" was a different
 * station on each timetable, so Find a train asks which instead (owner, 1 December 2026; trains-question.js →
 * `findStation`). In the alphabet's order, the same on every timetable; [] when the words name one station, or none.
 * @param {Readonly<Record<string, string>>} stations
 * @param {string} typed
 * @returns {string[]}
 */
export function townStations(stations, typed) {
    const q = words(typed);
    if (!q.length) return [];
    const same = (/** @type {string} */ w, /** @type {string} */ qw) => w === qw || (SHORT_FORMS[w] ?? []).includes(qw);
    // The words a name opens with, as typed — the last may be half typed, three letters or more ("bic") — or null.
    const opening = (/** @type {string} */ name) => {
        const w = words(name);
        const fits = w.length > q.length && q.every((qw, i) => same(w[i], qw) || (i === q.length - 1 && qw.length >= 3 && w[i].startsWith(qw)));
        return fits ? w.slice(0, q.length).join(' ') : null;
    };
    const all = Object.entries(stations).filter(([crs]) => crs !== 'MYB').map(([crs, name]) => ({ crs, name, names: [name, ...(ALSO_KNOWN_AS[crs] ?? [])] }));
    const found = all.map(s => ({ ...s, town: s.names.map(opening).find(Boolean) })).filter(s => s.town);
    const town = found[0]?.town;
    // One town, shared by two stations or more, and no station's whole name: "ayl" opens Aylesbury, a station of its own.
    if (found.length < 2 || found.some(s => s.town !== town) || all.some(s => s.names.some(n => words(n).join(' ') === town))) return [];
    return found.sort((a, b) => a.name.localeCompare(b.name)).map(s => s.crs);
}

/**
 * The order the page's searches put equal matches in (`matchStations`' `prefer`): busiest first on the timetable
 * RUNNING, on weekdays, so the station Enter opens does not change with the day tab. One function, for the station
 * box and Find a train alike, and for test/trains-questions.test.mjs to ask under both timetables.
 * @param {Readonly<Record<'now'|'dec', Readonly<Record<'SX', { dep: TrainRow[] }>>>>} timetables
 * @param {boolean} started  the new timetable is running
 * @returns {string[]}
 */
export const searchOrder = (timetables, started) => busiestStations(timetables[started ? 'dec' : 'now'].SX.dep, Infinity);

/**
 * The grid's rows in two bands, as Chiltern's two books divide them: the main line, and the Aylesbury line
 * via Amersham, which `STATION_ORDER` prints last. Found from the rows, never typed: a station is Amersham's
 * when every train calling there is an Amersham-line train (route 'A', or run on past Aylesbury along that
 * line — the Parkway trains carry no route code); the band runs from the first such station on (Aylesbury in
 * it, as the books place it). One band, and no band rows, when there is no such station.
 * @param {TrainRow[]} rows   every row the page holds, both timetables, both directions
 * @param {readonly string[]} [order]
 * @returns {{ label: string, stations: string[] }[]}
 */
export function stationBands(rows, order = STATION_ORDER) {
    const amersham = (/** @type {TrainRow} */ r) => r[2] === 'A' || (r[1] !== 'AYS' && lineOf(r[1])?.via === 'A');
    /** @type {Map<string, boolean>} */
    const onlyA = new Map();
    for (const r of rows) for (const c of callsOf(r)) onlyA.set(c, (onlyA.get(c) ?? true) && amersham(r));
    const at = order.findIndex(c => onlyA.get(c) === true);
    if (at === -1) return [{ label: 'Main line', stations: [...order] }];
    return [{ label: 'Main line', stations: order.slice(0, at) }, { label: 'Aylesbury via Amersham', stations: order.slice(at) }];
}

/**
 * @typedef {{ minute: number, end: string, via: string, known: boolean, calls: string[], some: string[], hours: number, of: number }} GridColumn
 *   calls — every station a train in this column stops at; some — those only SOME of its hours stop
 *   at; hours — how many of the `of` daytime hours it runs in at all
 */

/**
 * The basic hour as a stopping-pattern grid: one column per train that leaves at the same minute in most
 * daytime hours, one row per station, a dot where it stops.
 * A COLUMN IS EVERY HOUR'S TRAIN, NOT ONE OF THEM, or a station some hours skip reads as served every hour: a
 * station all the column's trains stop at is a dot, one only some stop at is in `some` (a half dot). The
 * column is named by the end most of its trains run to (a tie: the further along), and one running in fewer
 * than all the hours says how many. `known` is false when any stops are unpublished (the dots are then
 * `callsOf`'s inferred ones); `via` tells two Aylesbury columns apart.
 * @param {TrainRow[]} rows   leaving Marylebone, one day
 * @returns {{ columns: GridColumn[], stations: string[] }}
 */
export function stoppingGrid(rows) {
    const hours = PATTERN_HOURS.to - PATTERN_HOURS.from;
    const need = Math.floor(hours / 2) + 1;
    const rank = new Map(STATION_ORDER.map((c, i) => [c, i]));
    /** The value most of `xs` share; a tie goes to the furthest along the line. @param {string[]} xs */
    const mostly = (xs) => {
        /** @type {Map<string, number>} */
        const n = new Map();
        for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
        return [...n.entries()].sort((a, b) => b[1] - a[1] || (rank.get(b[0]) ?? -1) - (rank.get(a[0]) ?? -1) || a[0].localeCompare(b[0]))[0][0];
    };
    /** @type {Map<number, TrainRow[]>} */
    const byMinute = new Map();
    for (const r of rows) {
        const h = Number(r[0].slice(0, 2));
        if (h < PATTERN_HOURS.from || h >= PATTERN_HOURS.to || r[3]) continue;
        const m = Number(r[0].slice(3, 5));
        if (!byMinute.has(m)) byMinute.set(m, []);
        /** @type {TrainRow[]} */ (byMinute.get(m)).push(r);
    }
    const columns = [...byMinute.entries()]
        .filter(([, rs]) => new Set(rs.map(r => r[0].slice(0, 2))).size >= need)
        .sort((a, b) => a[0] - b[0])
        .map(([minute, rs]) => {
            /** @type {Map<string, number>} */
            const stopsAt = new Map();
            for (const r of rs) for (const c of callsOf(r)) stopsAt.set(c, (stopsAt.get(c) ?? 0) + 1);
            const calls = [...stopsAt.keys()];
            return {
                minute, end: mostly(rs.map(r => r[1])), via: mostly(rs.map(r => r[2])), known: rs.every(stopsKnown),
                calls, some: calls.filter(c => /** @type {number} */ (stopsAt.get(c)) < rs.length),
                hours: new Set(rs.map(r => r[0].slice(0, 2))).size, of: hours,
            };
        });
    return { columns, stations: orderStations(columns.map(c => c.calls)) };
}

/**
 * One station order out of several stopping lists. A station the books know goes where Chiltern prints it
 * (`STATION_ORDER` — the main line, then the Amersham line, Aylesbury with the latter), so every column reads
 * downwards in travel order; merging the lists alone put a via-Wycombe train's Aylesbury at the foot of the
 * main line. A station the books do not know goes straight after the one it follows in its own list.
 * @param {string[][]} lists
 * @param {readonly string[]} [canonical]
 * @returns {string[]}
 */
export function orderStations(lists, canonical = STATION_ORDER) {
    const rank = new Map(canonical.map((c, i) => [c, i]));
    /** @type {string[]} */
    const order = [];
    for (const list of [...lists].sort((a, b) => b.length - a.length)) {
        list.forEach((crs, i) => {
            if (order.includes(crs)) return;
            const r = rank.get(crs);
            if (r !== undefined) {
                const at = order.findIndex(c => (rank.get(c) ?? -1) > r);
                order.splice(at === -1 ? order.length : at, 0, crs);
                return;
            }
            const before = list.slice(0, i).reverse().find(c => order.includes(c));
            order.splice(before ? order.indexOf(before) + 1 : 0, 0, crs);
        });
    }
    return order;
}

/**
 * Pair the December grid's columns with today's, so a dot can say what changed: the same end on the same
 * route, the nearest minute within MAX_SHIFT_MIN. Returns, per December column index, today's column or null.
 * THE ROUTE IS PART OF WHERE A TRAIN GOES: both Aylesbury routes end at AYS, and `uncross` never swaps a
 * train via Amersham onto one via High Wycombe, so a column is never paired across them either.
 * @param {{ minute: number, end: string, via?: string }[]} now
 * @param {{ minute: number, end: string, via?: string }[]} dec
 * @returns {({ minute: number, end: string, calls: string[] }|null)[]}
 */
export function pairColumns(now, dec) {
    const used = new Set();
    // The route as `uncross` reads it: a line's onward station carries its line's route (AVP is via Amersham).
    const route = (/** @type {{ end: string, via?: string }} */ c) =>
        LINES[routeKey(['', c.end, c.via ?? '', '', ''])]?.via ?? c.via ?? '';
    // NEAREST FIRST OVER THE WHOLE GRID, not column by column (Trains audit, 4 Dec 2026): taken in December's order,
    // a :00 took today's :10 (10 minutes off) before December's :12 (2 minutes off) was asked, and the :12 was drawn
    // with nothing to compare. Every candidate pair is ranked by its gap, then taken once each side — December's
    // column order breaks a tie, as before.
    const gap = (/** @type {number} */ a, /** @type {number} */ b) => Math.min(Math.abs(a - b), 60 - Math.abs(a - b));
    const pairs = dec.flatMap((d, di) => now.map((n, ni) => ({ di, ni, gap: gap(n.minute, d.minute) }))
        .filter(x => now[x.ni].end === d.end && route(now[x.ni]) === route(d) && x.gap <= MAX_SHIFT_MIN))
        .sort((a, b) => a.gap - b.gap || a.di - b.di || a.ni - b.ni);
    const out = /** @type {any[]} */ (dec.map(() => null));
    for (const p of pairs) {
        if (out[p.di] || used.has(p.ni)) continue;
        out[p.di] = now[p.ni];
        used.add(p.ni);
    }
    return out;
}

/**
 * The last train from Marylebone to every station, before and after — the late turn's question, for
 * the whole network at once. Each figure is the station card's "Last train" (`summarise`), so the two
 * never disagree: on a typical day, the Monday-and-Friday and Wednesday-only trains left out.
 * @param {TrainRow[]} nowRows  trains leaving Marylebone, today's timetable
 * @param {TrainRow[]} decRows  the same, December's
 * @returns {{ crs: string, now: string|null, dec: string|null, shift: number|null,
 *   kind: 'same'|'later'|'earlier'|'new'|'gone' }[]}
 *   in the books' order · shift: minutes December's is later, negative for earlier, null when a side has no train
 */
export function lastTrains(nowRows, decRows) {
    const called = new Set([...nowRows, ...decRows].flatMap(r => callsOf(r)));
    return orderStations([[...called]]).map((crs) => {
        const now = summarise(nowRows, crs, 'dep').last, dec = summarise(decRows, crs, 'dep').last;
        const shift = now && dec ? serviceMinutes(dec) - serviceMinutes(now) : null;
        /** @type {'same'|'later'|'earlier'|'new'|'gone'} */
        const kind = !now ? 'new' : !dec ? 'gone' : shift === 0 ? 'same' : /** @type {number} */ (shift) > 0 ? 'later' : 'earlier';
        return { crs, now, dec, shift, kind };
    }).filter(r => r.now || r.dec);
}

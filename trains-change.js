// @ts-check
/**
 * trains-change.js — PURE: what changes at Marylebone when the December 2026 timetable starts.
 *
 * Owns every judgement the Trains page makes about two timetables; the page only renders. No DOM,
 * no Firebase, no clock — `today` is always passed in, so every answer here is testable.
 *
 * ── WHAT "THE SAME TRAIN" MEANS, AND WHY IT IS AN ALIGNMENT ─────────────────────────────────────
 *
 * Neither source carries an identity that survives a timetable change, so a train cannot be
 * looked up in December by name. What a member of staff means by "the 17:15 to Aylesbury" is the
 * train in that SLOT — the one leaving for the same place at about the same time. So each route's
 * two lists of times are ALIGNED: paired in order, never crossing, at the lowest total shift, and
 * a time is left unpaired — new, or no longer running — only when pairing it would cost more than
 * `MAX_SHIFT_MIN`. Order-preserving matters: a greedy nearest-time match can pair the 17:10 with
 * the 17:20 and the 17:20 with the 17:08, which reads as two trains swapping places when nothing
 * of the kind happened.
 *
 * The threshold is a judgement, stated once here. Twenty minutes keeps a retimed train recognisable
 * ("6 minutes later") without pairing a half-hourly service with a different train an hour on.
 *
 * ── THE ROUTE IS PART OF WHERE A TRAIN GOES ─────────────────────────────────────────────────────
 *
 * Aylesbury is reached via High Wycombe or via Amersham, and the journeys differ by most of an
 * hour, so the two are different routes here. A train that keeps its time but changes route is
 * therefore reported as one gone and one new, which is what it is to the person on it.
 *
 * ── A LINE THAT RUNS ON IS ONE LINE ─────────────────────────────────────────────────────────────
 *
 * Aylesbury Vale Parkway trains are the Amersham-line Aylesbury trains running one stop further,
 * and Birmingham Snow Hill and Stourbridge Junction trains are Birmingham Moor Street trains run on
 * (owner, 7 Oct 2026). Treated as destinations of their own, a train cut back from the Parkway to
 * Aylesbury read as one train removed and another added, and the basic hour showed a half-hourly
 * line as two unrelated hourly services. So `LINES` folds a line's onward stops into the line: the
 * trains are compared as one list, and a train whose time holds but whose end moves is a
 * 'terminus' change — "Will end at Aylesbury", "Will go on to Stourbridge Junction" (`changeLabel`).
 * Each train still says where it actually ends; nothing about the destination is lost.
 *
 * ── THE RAILWAY DAY STARTS AT 03:00 ─────────────────────────────────────────────────────────────
 *
 * A 00:15 departure is the last train of the evening, not the first of the morning, so every
 * ordering here counts minutes from 03:00 (`serviceMinutes`).
 */

import { WEEKDAYS, runsOn } from './trains-weekdays.js';
import { MONTH_NAMES, DAY_NAMES_FULL, londonDate, londonClock } from './date-format.js';

/** The largest retiming still reported as "the same train, moved". See the header. */
export const MAX_SHIFT_MIN = 20;

/** The largest gap between a train that stops running and a new one still read as the same train
 *  going somewhere else. Tighter than MAX_SHIFT_MIN on purpose: across routes, nothing else ties
 *  the two together. */
export const MAX_REROUTE_MIN = 5;

/**
 * Lines that run on: the onward stops' trains are this line's trains (see the header). Keyed by the
 * line's route key; `onward` lists the stations past the line's own, NEAREST FIRST, each with the
 * short name a train's row uses under its time.
 * @type {Readonly<Record<string, Readonly<{ station: string, via: string, onward: ReadonlyArray<{ station: string, short: string }> }>>>}
 */
export const LINES = Object.freeze({
    // "Aylesbury Vale", not "Parkway": five stations on the page are Parkways (v24.83).
    AYSA: Object.freeze({ station: 'AYS', via: 'A', onward: Object.freeze([{ station: 'AVP', short: 'Aylesbury Vale' }]) }),
    BMO:  Object.freeze({ station: 'BMO', via: '',  onward: Object.freeze([
        { station: 'BSW', short: 'Snow Hill' }, { station: 'SBJ', short: 'Stourbridge' }]) }),
});

/** An onward station's route key → the line it belongs to. Onward stations carry no route. */
const LINE_OF = /** @type {Record<string, string>} */ (Object.fromEntries(
    Object.entries(LINES).flatMap(([key, line]) => line.onward.map(o => [o.station, key]))));

/**
 * How far along its line a station is: 0 for the line's own station, 1 for the first onward stop…
 * −1 when the station is not on a line.
 * @param {string} station
 * @returns {number}
 */
export function lineDepth(station) {
    for (const line of Object.values(LINES)) {
        if (line.station === station) return 0;
        const i = line.onward.findIndex(o => o.station === station);
        if (i >= 0) return i + 1;
    }
    return -1;
}

/** The hours the basic pattern is read from — the middle of the day, which the page calls DAYTIME.
 *  Never "off-peak" on screen: at a ticket office that word means a fare (v24.83). */
export const PATTERN_HOURS = Object.freeze({ from: 10, to: 16 });

/** @typedef {[string, string, string, string, string]} TrainRow  [time 'HH:MM', station, route, days, stops] */
/** @typedef {'same'|'earlier'|'later'|'new'|'gone'|'rerouted'|'terminus'|'passes'|'calls'} ChangeKind
 *  passes / calls are a STATION's view only (trains-stations.js, `stationTrains`): a train that still
 *  runs but stops calling there, or that already ran and starts calling there. */
/**
 * @typedef {object} PairedTrain
 * @property {string|null} now    the current time, or null for a new train
 * @property {string|null} dec    the December time, or null for one that stops running
 * @property {ChangeKind} kind
 * @property {number} shift       minutes later (+) or earlier (−); 0 when unpaired
 * @property {string} days        the current train's weekday exception ('' when none)
 * @property {{ station: string, via: string, time: string }} [other]  for 'rerouted': the train
 *           on the OTHER route it became (seen from the old route) or came from (from the new one)
 * @property {'old'|'new'} [side]  for 'rerouted': which of the two routes this row is listed under
 * @property {string} [nowTo]     the station the current train ends (or, arriving, starts) at
 * @property {string} [decTo]     the same for the December train — they differ only on a 'terminus' change
 */
/**
 * @typedef {object} RouteChange
 * @property {string} key         station + route, e.g. 'AYSH'
 * @property {string} station
 * @property {string} via         '' | 'H' | 'A'
 * @property {number} nowCount
 * @property {number} decCount
 * @property {PairedTrain[]} trains
 * @property {Record<ChangeKind, number>} tally
 */

/**
 * Minutes since 03:00 — the railway day.
 * @param {string} hhmm
 * @returns {number}
 */
export function serviceMinutes(hhmm) {
    const h = Number(hhmm.slice(0, 2)), m = Number(hhmm.slice(3, 5));
    return (h * 60 + m - 180 + 1440) % 1440;
}

/**
 * The route key — the station, plus the route where the station has two; an extension's trains
 * take the key of the line they run on from (`LINES`).
 * @param {TrainRow} row
 * @returns {string}
 */
export const routeKey = (row) => LINE_OF[row[1] + row[2]] ?? row[1] + row[2];

/**
 * Pair two sorted lists of times in order, at the least total shift (see the header).
 *
 * A textbook sequence alignment: leaving a time unpaired costs `maxShift`, pairing two costs the
 * minutes between them, and a pair further apart than `maxShift` is not allowed at all. So any two
 * times within the threshold are always better paired than both left over.
 *
 * @param {TrainRow[]} nowRows   one route's current trains, in service order
 * @param {TrainRow[]} decRows   the same route's December trains, in service order
 * @param {number} [maxShift]
 * @returns {PairedTrain[]}
 */
export function alignTimes(nowRows, decRows, maxShift = MAX_SHIFT_MIN) {
    const a = nowRows.map(r => serviceMinutes(r[0]));
    const b = decRows.map(r => serviceMinutes(r[0]));
    const n = a.length, m = b.length;
    // cost[i][j] — the cheapest alignment of the first i current and first j December times.
    const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) cost[i][0] = i * maxShift;
    for (let j = 1; j <= m; j++) cost[0][j] = j * maxShift;
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const d = Math.abs(a[i - 1] - b[j - 1]);
            const pair = d <= maxShift ? cost[i - 1][j - 1] + d : Infinity;
            cost[i][j] = Math.min(pair, cost[i - 1][j] + maxShift, cost[i][j - 1] + maxShift);
        }
    }
    /** @type {PairedTrain[]} */
    const out = [];
    let i = n, j = m;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0) {
            const d = Math.abs(a[i - 1] - b[j - 1]);
            if (d <= maxShift && cost[i][j] === cost[i - 1][j - 1] + d) {
                const shift = b[j - 1] - a[i - 1];
                out.push({
                    now: nowRows[i - 1][0], dec: decRows[j - 1][0], shift, days: nowRows[i - 1][3],
                    kind: shift === 0 ? 'same' : shift > 0 ? 'later' : 'earlier',
                    nowTo: nowRows[i - 1][1], decTo: decRows[j - 1][1],
                });
                i--; j--; continue;
            }
        }
        if (i > 0 && cost[i][j] === cost[i - 1][j] + maxShift) {
            out.push({ now: nowRows[i - 1][0], dec: null, kind: 'gone', shift: 0, days: nowRows[i - 1][3], nowTo: nowRows[i - 1][1] });
            i--;
        } else {
            out.push({ now: null, dec: decRows[j - 1][0], kind: 'new', shift: 0, days: '', decTo: decRows[j - 1][1] });
            j--;
        }
    }
    out.reverse();
    // The backtrack interleaves the unpaired rows by table position, not by time; a reader scans
    // the list by time. Stable, so two trains at one minute keep their alignment order.
    const at = (/** @type {PairedTrain} */ t) => serviceMinutes(/** @type {string} */ (t.now ?? t.dec));
    return out.sort((x, y) => at(x) - at(y));
}

/** A weekday exception and the one its partner carries (`foldWeekdayVariants`). */
const OPPOSITE_DAYS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({ MFO: 'MFX', MFX: 'MFO' }));

/**
 * The current timetable runs a few weekday trains at two times — one on Mondays and Fridays, one
 * Tuesday to Thursday. December has one train. Alignment pairs one of the two and leaves the other
 * "no longer runs", which is wrong: it still runs, at the December time. So a left-over train with
 * a day exception is paired to its partner's December time when the partner carries the opposite
 * exception and the gap is within MAX_SHIFT_MIN.
 *
 * @param {PairedTrain[]} trains  one route, aligned
 * @returns {PairedTrain[]}
 */
export function foldWeekdayVariants(trains) {
    return trains.map((t) => {
        if (t.kind !== 'gone' || !OPPOSITE_DAYS[t.days] || !t.now) return t;
        const partner = trains.find(p => p.days === OPPOSITE_DAYS[t.days] && p.now && p.dec
            && Math.abs(serviceMinutes(/** @type {string} */ (p.dec)) - serviceMinutes(/** @type {string} */ (t.now))) <= MAX_SHIFT_MIN);
        if (!partner) return t;
        const shift = serviceMinutes(/** @type {string} */ (partner.dec)) - serviceMinutes(t.now);
        return { ...t, dec: partner.dec, decTo: partner.decTo, shift, kind: shift === 0 ? 'same' : shift > 0 ? 'later' : 'earlier' };
    });
}

/**
 * @typedef {{ t: PairedTrain, n: TrainRow|undefined, d: TrainRow|undefined }} StationPair
 *   one of the line's pairs read at a station (trains-stations.js, `stationTrains`): the pairing and its two rows
 */

/**
 * A pair whose December partner was chosen at a station (trains-stations.js, `uncross`; `foldVariantsAt`), said
 * as what it now is: the same route — kept, or a new end — or a train that now comes from or goes to somewhere
 * else (`rerouted`, seen from today's side).
 * @param {StationPair} p  changed in place
 */
export function restatePair(p) {
    const n = /** @type {TrainRow} */ (p.n), d = /** @type {TrainRow} */ (p.d);
    const { other: _other, side: _side, ...t } = p.t;
    const shift = serviceMinutes(d[0]) - serviceMinutes(n[0]);
    p.t = routeKey(n) === routeKey(d)
        ? { ...t, dec: d[0], decTo: d[1], shift, kind: n[1] !== d[1] ? 'terminus' : shift === 0 ? 'same' : shift > 0 ? 'later' : 'earlier' }
        : { ...t, dec: d[0], decTo: d[1], shift, kind: 'rerouted', side: 'old', other: { station: d[1], via: d[2], time: d[0] } };
}

/**
 * ONE SLOT'S TWO WEEKDAY VERSIONS, ON TWO ROUTES — `foldWeekdayVariants` read at a station. Nothing in either book
 * names a train across the change (the header: a train is its SLOT), and the one thing the books say that ties two
 * rows into one slot is the weekday exception: a Mondays-and-Fridays train and a not-Mondays-and-Fridays one at
 * about the same time are its two versions. `foldWeekdayVariants` reads that within a route; at a station the two
 * can be on DIFFERENT routes. Coming back from Princes Risborough at 07:21, Tuesday to Thursday's train starts there
 * (the 08:07 into Marylebone) and Monday and Friday's is the Oxford train (the 08:03), at the same stops and
 * minutes. December's 07:13 from there runs every weekday, and a Monday's card said the 07:21 "Will no longer stop
 * here" and listed the 07:13 as "New train" — one train lost and one added, two in the tally — where Tuesday to
 * Thursday read "8 mins earlier" (review of v26.60, Nov 2026).
 *
 * So a train that stops calling here (no December partner here), carrying MFO or MFX, takes a December train that
 * calls here when THAT train is paired with the opposite version — which calls here too, so the two are one slot
 * HERE — and with nothing on this one's days, within MAX_SHIFT_MIN where the passenger gets on, on the same
 * Aylesbury route ("the route is part of where a train goes"), the nearest first. Time alone is never the
 * evidence. It is then said as a re-paired train is (`restatePair`): "8 mins earlier, will start here". The line's
 * own pairing, which the time lookup reads at Marylebone, is unchanged.
 * @param {StationPair[]} pairs  changed in place
 * @param {TrainRow[]} decRows
 * @param {(row: TrainRow|undefined) => boolean} here  whether a row calls at the station
 * @param {(row: TrainRow) => number} at  a row's service minutes where the passenger gets on there
 */
export function foldVariantsAt(pairs, decRows, here, at) {
    const via = (/** @type {TrainRow} */ r) => LINES[routeKey(r)]?.via ?? r[2];
    const weekdays = (/** @type {string} */ days) => WEEKDAYS.filter(w => runsOn(days, w));
    for (const p of pairs) {
        const n = p.n, opposite = OPPOSITE_DAYS[p.t.days];
        if (!n || !opposite || !here(n) || here(p.d)) continue;
        const best = decRows.filter((d) => {
            if (!here(d) || via(d) !== via(n) || Math.abs(at(d) - at(n)) > MAX_SHIFT_MIN) return false;
            const by = pairs.filter(q => q.d === d);
            return by.some(q => here(q.n) && q.t.days === opposite) && !by.some(q => weekdays(p.t.days).some(w => runsOn(q.t.days, w)));
        }).sort((a, b) => Math.abs(at(a) - at(n)) - Math.abs(at(b) - at(n)))[0];
        if (!best) continue;
        p.d = best;
        restatePair(p);
    }
}

/** @param {TrainRow[]} rows */
const byService = (rows) => [...rows].sort((x, y) => serviceMinutes(x[0]) - serviceMinutes(y[0]));

/** A row's calling stations as codes, from the stops field ("CRSHHMM …", as `parseStops` in
 *  trains-stations.js reads it). Empty when its stops are not known. @param {TrainRow|undefined} row */
const stopCodes = (row) => (row?.[4] ?? '').split(' ').filter(Boolean).map(s => s.slice(0, 3));

/**
 * Every route on one day and direction, compared. Busiest December route first; a route that
 * stops altogether sorts by its current count instead, so it is not buried.
 *
 * @param {TrainRow[]} nowRows
 * @param {TrainRow[]} decRows
 * @returns {RouteChange[]}
 */
export function compareRoutes(nowRows, decRows) {
    /** @type {Map<string, { now: TrainRow[], dec: TrainRow[] }>} */
    const routes = new Map();
    const bucket = (/** @type {TrainRow} */ r) => {
        const k = routeKey(r);
        if (!routes.has(k)) routes.set(k, { now: [], dec: [] });
        return /** @type {{ now: TrainRow[], dec: TrainRow[] }} */ (routes.get(k));
    };
    for (const r of nowRows) bucket(r).now.push(r);
    for (const r of decRows) bucket(r).dec.push(r);

    const compared = [...routes.entries()].map(([key, { now, dec }]) => {
        const sample = now[0] ?? dec[0];
        const line = LINES[key];
        // On a line with an extension, a kept train whose END moved is a terminus change.
        const trains = foldWeekdayVariants(alignTimes(byService(now), byService(dec))).map(t =>
            (t.kind === 'same' || t.kind === 'earlier' || t.kind === 'later') && t.nowTo && t.decTo && t.nowTo !== t.decTo
                ? { ...t, kind: /** @type {ChangeKind} */ ('terminus') } : t);
        return {
            key, station: line?.station ?? sample[1], via: line?.via ?? sample[2],
            nowCount: now.length, decCount: dec.length, trains,
            tally: /** @type {Record<ChangeKind, number>} */ ({ same: 0, earlier: 0, later: 0, new: 0, gone: 0, rerouted: 0, terminus: 0 }),
        };
    });
    // Two trains on different routes are one train going somewhere else only if they share a stop
    // beyond Marylebone. Coming back, two DIFFERENT trains reach Marylebone within minutes of each
    // other: the withdrawn 07:54 from Gerrards Cross was paired with a Banbury fast that calls at none
    // of its stations, so the Gerrards Cross card said a train that no longer runs "Will no longer
    // stop here", and Banbury's said a brand-new one "Will stop here" (v24.89, the 48-hour review).
    // Where either side's stops are not known, the time alone decides, as before.
    const nowBy = new Map(nowRows.map(r => [`${r[0]} ${r[1]} ${r[3] ?? ''}`, r]));
    const decBy = new Map(decRows.map(r => [`${r[0]} ${r[1]}`, r]));
    relinkAcrossRoutes(compared, (gone, fresh) => {
        const a = stopCodes(nowBy.get(`${gone.now} ${gone.nowTo} ${gone.days ?? ''}`));
        const b = stopCodes(decBy.get(`${fresh.dec} ${fresh.decTo}`));
        return !a.length || !b.length || a.some(c => b.includes(c));
    });
    for (const r of compared) for (const t of r.trains) r.tally[t.kind]++;
    return compared.sort((x, y) => Math.max(y.decCount, y.nowCount) - Math.max(x.decCount, x.nowCount) || x.key.localeCompare(y.key));
}

/**
 * A train that stops running on one route and a new one at the same time on another are, to the
 * person who catches it, one train that now goes somewhere else — the 10:36 to Banbury running on
 * to Birmingham, or an Aylesbury train changing route. Pairs each such left-over with the nearest
 * left-over on a different route, closest first, within MAX_REROUTE_MIN; both become 'rerouted'
 * and each names the other. Mutates the routes it is given.
 *
 * @param {{ station: string, via: string, key: string, trains: PairedTrain[] }[]} routes
 * @param {(gone: PairedTrain, fresh: PairedTrain) => boolean} [samePath]  whether the two can be one
 *   train at all — `compareRoutes` asks that they share a stop; the time alone decides without it
 */
export function relinkAcrossRoutes(routes, samePath = () => true) {
    const gone = [], fresh = [];
    for (const r of routes) {
        for (const t of r.trains) {
            if (t.kind === 'gone' && t.now) gone.push({ r, t, at: serviceMinutes(t.now) });
            if (t.kind === 'new' && t.dec) fresh.push({ r, t, at: serviceMinutes(t.dec) });
        }
    }
    const pairs = [];
    for (const g of gone) for (const f of fresh) {
        const gap = Math.abs(g.at - f.at);
        if (g.r.key !== f.r.key && gap <= MAX_REROUTE_MIN && samePath(g.t, f.t)) pairs.push({ g, f, gap });
    }
    pairs.sort((x, y) => x.gap - y.gap || x.g.at - y.g.at);
    const used = new Set();
    for (const { g, f } of pairs) {
        if (used.has(g.t) || used.has(f.t)) continue;
        used.add(g.t); used.add(f.t);
        const shift = f.at - g.at;
        g.t.kind = 'rerouted'; g.t.side = 'old'; g.t.dec = f.t.dec; g.t.decTo = f.t.decTo; g.t.shift = shift;
        g.t.other = endOf(f.r, f.t.decTo, /** @type {string} */ (f.t.dec));
        f.t.kind = 'rerouted'; f.t.side = 'new'; f.t.now = g.t.now; f.t.nowTo = g.t.nowTo; f.t.shift = shift; f.t.days = g.t.days;
        f.t.other = endOf(g.r, g.t.nowTo, /** @type {string} */ (g.t.now));
    }
}

/**
 * The other end of a rerouted train, named by where THAT train actually goes — on a line that runs
 * on, the route's own station is not necessarily it (the 10:36 to Banbury runs on to Snow Hill, not
 * to Moor Street). The route's `via` belongs to the route's own station only.
 * @param {{ station: string, via: string }} route
 * @param {string|undefined} to
 * @param {string} time
 */
function endOf(route, to, time) {
    const station = to ?? route.station;
    return { station, via: station === route.station ? route.via : '', time };
}

/** How far either side of a typed time the lookup lists trains. The page's words read it from here. */
export const NEAR_WINDOW_MIN = 15;

/**
 * Every train within `window` minutes of a time, before and after — "what happens to the 17:15?".
 *
 * @param {TrainRow[]} nowRows
 * @param {TrainRow[]} decRows
 * @param {string} hhmm
 * @param {number} [window]
 * @returns {{ now: TrainRow[], dec: TrainRow[] }}
 */
export function trainsNear(nowRows, decRows, hhmm, window = NEAR_WINDOW_MIN) {
    const at = serviceMinutes(hhmm);
    const near = (/** @type {TrainRow[]} */ rows) =>
        byService(rows.filter(r => Math.abs(serviceMinutes(r[0]) - at) <= window));
    return { now: near(nowRows), dec: near(decRows) };
}

/**
 * Read a typed time the way people type one — "17:15", "17.15", "1715", "715", "7:05" — or SAY one:
 * "5.15pm", "515pm", "5:15 pm", "5pm", "12am" (v24.79), or write one short, "5.15p", "515a" (24-hour
 * check, 22 Nov 2026: refused, "5.15p" left the last answer up beneath it — a 05:15 one). An a.m./p.m.
 * tail decides the half of the day; without one a bare hour is refused, because "5" is 05:00 to a
 * parser and 17:00 to the person typing it. Returns 'HH:MM', or null when it is not a time — never a
 * guess at what was meant.
 *
 * @param {string} text
 * @returns {string|null}
 */
export function parseTypedTime(text) {
    const s = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '');
    const half = s.match(/^(.*?)([ap])\.?(?:m\.?)?$/);
    const body = half ? half[1] : s;
    const pm = half ? half[2] === 'p' : null;
    let h, m;
    const sep = body.match(/^(\d{1,2})[:.](\d{2})$/);
    if (sep) { h = Number(sep[1]); m = Number(sep[2]); }
    else if (/^\d{3,4}$/.test(body)) { h = Number(body.slice(0, -2)); m = Number(body.slice(-2)); }
    else if (pm !== null && /^\d{1,2}$/.test(body)) { h = Number(body); m = 0; }
    else return null;
    if (pm !== null) {
        if (h < 1 || h > 12) return null;          // "13pm" is not a time anyone says
        h = (h % 12) + (pm ? 12 : 0);              // 12am is midnight, 12pm midday
    }
    if (h > 23 || m > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * NOW, ON A LONDON CLOCK, WHATEVER THE DEVICE IS SET TO (external review, v27.61): at one instant a phone set to Paris
 * answered "Aylesbury" with the 18:30 where London's gave the 17:30, because every time on this page — the next train,
 * the railway day, the day tab it opens on — was read off the device's own clock. The timetables are London's, so the
 * page reads London's: a Date whose LOCAL fields (`getHours`, `getDate`, `getDay`) are London's wall clock now, built
 * from date-format.js's `londonDate` and `londonClock`, which format through `Intl` in Europe/London.
 *
 * Its instant is not the real one on a device elsewhere — only its fields are read, never its time value. One hour a year
 * cannot be held: on the day a device's OWN clock skips forward, while London's wall clock reads a time that day skips,
 * the field reads an hour on. On a device set to Paris that is the last Sunday of March (28 March 2027), the day London's
 * clocks change too, while London reads 02:00–02:59; on one set to New York or Los Angeles it is the second Sunday of
 * March (14 March 2027), while London reads 02:00–02:59 GMT. A device on London time is never affected, and the rest of
 * the year London's field is exact.
 * @param {number|Date} [at]  the instant, now by default
 * @returns {Date}
 */
export function londonNow(at = Date.now()) {
    const d = londonDate(at);
    const [h, m] = londonClock(at).split(':').map(Number);
    d.setHours(h, m, new Date(at).getSeconds(), 0);
    return d;
}

/**
 * Today's date AS THE RAILWAY COUNTS IT: before 03:00 it is still yesterday (the header's rule). The
 * books file the 00:01, 00:05 and 00:10 departures under the evening before, so a page choosing its
 * day by the calendar answered from the wrong timetable for the first minutes after midnight — "no
 * Saturday train at 00:05" while Friday's 00:05 to Banbury had not gone (whole-app review, Oct
 * 2026). Wall-clock, not "now minus three hours", so a clock change cannot move the boundary.
 * The clock is LONDON's (`londonNow`), whatever the device is set to.
 * @param {Date} [now]
 * @returns {Date}
 */
export function railwayToday(now = londonNow()) {
    const d = new Date(now);
    if (d.getHours() < 3) d.setDate(d.getDate() - 1);
    return d;
}

/**
 * Whole days from `today` to the change, counted on calendar dates (never by milliseconds, which a
 * clock change in October would make 23 or 25 hours). 0 on the day itself; negative after it.
 *
 * @param {Date} today
 * @param {string} changeDate  'YYYY-MM-DD'
 * @returns {number}
 */
export function daysUntil(today, changeDate) {
    const [y, mo, d] = changeDate.split('-').map(Number);
    const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    return Math.round((Date.UTC(y, mo - 1, d) - a) / 86_400_000);
}

/**
 * A number of minutes in a change's words — "1 min", "6 mins" — whichever way it moved: the sign is said
 * by the word after it ("later", "earlier"). The figures table writes a journey as "24 min", a unit after
 * a figure; a change is a count, and takes the plural.
 * @param {number} n
 * @returns {string}
 */
export const minsWords = (n) => `${Math.abs(n)} min${Math.abs(n) === 1 ? '' : 's'}`;

/**
 * The wording for one paired train's change: the chip beside a train on a station card, and the
 * lookup's answer. Not the only place the page writes change words — the Last trains panel's chips
 * (trains-render.js → `renderLastTrains`), the lookup's own small print and the headline chips
 * (trains-headlines.js → `headlineChip`) write theirs — but the one place a PAIRED TRAIN's are.
 * Every count of minutes in them is `minsWords`'s.
 *
 * TENSE FOLLOWS THE CHANGE DATE. Before it, a new end is "Will go on to …": the page's first column
 * is TODAY, so "Now runs to" read as a fact about the current timetable. From the change, the same
 * train "Now goes on to …" — until v24.83 it said "Will" for weeks after it had happened. The
 * caller says which (`started`); nothing here reads a clock.
 *
 * A STATION CARD SAYS "HERE". A train whose new end is the card's own station said "Will end at
 * Aylesbury" on Aylesbury's card and "7 mins later, will come from High Wycombe" on High Wycombe's
 * (Trains review, Nov 2026): the card names its station once, in its title, and a row naming it again
 * read as somewhere else. Given `here`, an end there is "Will end here" / "Now ends here" leaving
 * London, "Will start here" / "Now starts here" coming back. The lookup is timed at Marylebone, where
 * no station is "here", and passes none.
 *
 * @param {PairedTrain & { farShift?: number, atShift?: number }} t
 * @param {Readonly<Record<string, string>>} [stations]  names for a rerouted train's other route
 * @param {'dep'|'arr'} [dir]  leaving Marylebone ("runs to") or arriving ("comes from")
 * @param {{ started?: boolean, withTime?: boolean, here?: string }} [opts]  started: the change has happened ·
 *   withTime: add the December time to a new end (a station card already shows it in its own cell) ·
 *   here: the station whose card the row is on
 * @returns {string}
 */
export function changeLabel(t, stations = {}, dir = 'dep', { started = false, withTime = true, here = '' } = {}) {
    const mins = minsWords;
    // On a station card a new end can come with a new time at the station itself (`atShift`).
    const at = /** @type {{ atShift?: number }} */ (t).atShift ?? 0;
    const moved = (/** @type {string} */ what) => at ? `${mins(Math.abs(at))} ${at > 0 ? 'later' : 'earlier'}, ${what[0].toLowerCase()}${what.slice(1)}` : what;
    /** A new end at the card's own station, from the station's side (see above). */
    const endsHere = () => dir === 'arr' ? (started ? 'Now starts here' : 'Will start here') : (started ? 'Now ends here' : 'Will end here');
    switch (t.kind) {
        case 'same': {
            // The time a passenger catches it holds; where it gets them to may not.
            const far = t.farShift ?? 0;
            if (!far) return 'No change';
            return `Same time, gets ${dir === 'dep' ? 'there' : 'in'} ${mins(Math.abs(far))} ${far > 0 ? 'later' : 'earlier'}`;
        }
        case 'later':   return `${mins(t.shift)} later`;
        case 'earlier': return `${mins(-t.shift)} earlier`;
        case 'new':     return 'New train';
        // A train that goes is still running until the change: "No longer runs" said so of twelve trains
        // a member could catch that evening (Trains review, Nov 2026).
        case 'gone':    return started ? 'No longer runs' : 'Will stop running';
        case 'passes':  return started ? 'No longer stops here' : 'Will no longer stop here';
        case 'calls':   return started ? 'Now stops here' : 'Will stop here';
        case 'terminus': {
            const to = /** @type {string} */ (t.decTo), name = stations[to] ?? to;
            if (here && to === here) return moved(endsHere());
            const further = lineDepth(to) > lineDepth(/** @type {string} */ (t.nowTo));
            const what = dir === 'arr' ? (started ? `Now starts at ${name}` : `Will start at ${name}`)
                : further ? (started ? `Now goes on to ${name}` : `Will go on to ${name}`)
                : (started ? `Now ends at ${name}` : `Will end at ${name}`);
            return t.shift && withTime ? `${what}, ${t.dec}` : moved(what);
        }
        default: {
            const o = /** @type {NonNullable<PairedTrain['other']>} */ (t.other);
            if (here && t.side !== 'new' && o.station === here) return moved(endsHere());
            const where = routeName(stations, o.station, o.via);
            if (t.side === 'new') return dir === 'dep' ? `Was the ${o.time} to ${where}` : `Was the ${o.time} from ${where}`;
            const verb = dir === 'dep' ? (started ? 'Now runs to' : 'Will run to') : (started ? 'Now comes from' : 'Will come from');
            return t.shift && withTime ? `${verb} ${where}, ${o.time}` : moved(`${verb} ${where}`);
        }
    }
}

/**
 * Where the page is in the timetable's life, and the words that follow from it — one pure answer, so
 * the coordinator's date decisions are tested rather than read (v24.83).
 *   - before the change: the first column is "Now", the countdown counts down;
 *   - from the change: the first column is "Until <the day before>", and "today" means December;
 *   - after December's books expire: both timetables have ended, and the page says so.
 * `festive` keeps the Christmas note up until the last day of Chiltern's further changes.
 *
 * THE COUNTDOWN COUNTS CALENDAR DAYS. Everything else here follows the railway day (`railwayToday`),
 * because that is what says which timetable is running. The chip's words name a day — "today",
 * "tomorrow", "2 days to go" — and a member reads those against the calendar, so they count from
 * `calendarDay`: counted from the railway day, 00:30 on Sunday 13 December said "Starts tomorrow"
 * (read as the Monday) and 01:00 on the Monday "Starts today" (whole-app check, Nov 2026). The page
 * passes both (trains-cards.js → `phase`); given one date, both answers come from it.
 * And "Timetables ended" is plural because both columns' books have ended — the overview's own words.
 * @param {Date} today  the RAILWAY day (`railwayToday`)
 * @param {{ change: string, festiveUntil: string, validUntil: string }} dates  'YYYY-MM-DD' each
 * @param {Date} [calendarDay]  the calendar date the countdown's words count from (default `today`)
 * @returns {{ phase: 'before'|'running'|'ended', started: boolean, countdown: string, oldLabel: string, newLabel: string, festive: boolean }}
 */
export function timetablePhase(today, { change, festiveUntil, validUntil }, calendarDay = today) {
    const toChange = daysUntil(today, change);
    const phase = daysUntil(today, validUntil) < 0 ? 'ended' : toChange <= 0 ? 'running' : 'before';
    const away = daysUntil(calendarDay, change);
    const countdown = phase === 'ended' ? 'Timetables ended'
        : away > 1 ? `${away} days to go` : away === 1 ? 'Starts tomorrow' : away === 0 ? 'Starts today' : 'Now running';
    return {
        phase, started: toChange <= 0, countdown,
        oldLabel: toChange <= 0 ? `Until ${dateWords(change, -1, { short: true })}` : 'Now',
        newLabel: `From ${dateWords(change, 0, { short: true })}`,
        festive: daysUntil(today, festiveUntil) >= 0,
    };
}

/**
 * A 'YYYY-MM-DD' date, moved by `offset` days, as the page writes one: "13 December", "13 Dec",
 * "Sunday 13 December". Derived, never typed: the next timetable change moves CHANGE_DATE and every
 * sentence follows (v24.83 — seventeen visible strings had the day written in by hand).
 * @param {string} iso
 * @param {number} [offset]
 * @param {{ short?: boolean, weekday?: boolean }} [opts]
 * @returns {string}
 */
export function dateWords(iso, offset = 0, { short = false, weekday = false } = {}) {
    const [y, m, d] = iso.split('-').map(Number);
    const at = new Date(Date.UTC(y, m - 1, d + offset));
    const month = MONTH_NAMES[at.getUTCMonth()];
    const words = `${at.getUTCDate()} ${short ? month.slice(0, 3) : month}`;
    return weekday ? `${DAY_NAMES_FULL[at.getUTCDay()]} ${words}` : words;
}

/**
 * The month of a 'YYYY-MM-DD' date, as the page names a timetable by it: "December". Derived, as
 * `dateWords` is, so books that start in May are not called December.
 * @param {string} iso
 * @returns {string}
 */
export const monthWords = (iso) => dateWords(iso).replace(/^\d+ /, '');

/**
 * The holidays inside a window of dates, as the page names them: 'Christmas and New Year',
 * 'Christmas', 'New Year' or ''. For the weeks after the change in which Chiltern says it will change
 * times again (`FURTHER_CHANGES_UNTIL`): the note about them named Christmas in typed words while a
 * generated date switched it on, so moving the dates for the next books would have had it talk of
 * Christmas in May (whole-app fix, Nov 2026). Compared as ISO strings, which sort as dates.
 * @param {string} from   'YYYY-MM-DD', the window's first day
 * @param {string} until  'YYYY-MM-DD', its last
 * @returns {string}
 */
export function holidaysWithin(from, until) {
    const y = Number(from.slice(0, 4));
    const inside = (/** @type {string} */ day) => from <= day && day <= until;
    return [inside(`${y}-12-25`) && 'Christmas', (inside(`${y}-01-01`) || inside(`${y + 1}-01-01`)) && 'New Year']
        .filter(Boolean).join(' and ');
}

/**
 * A train's weekday exception, in words. '' when it runs every day of its kind. A list of weekdays
 * (trains-weekdays.js, `daysCode`) reads as one: "Mon, Tue, Thu and Fri only".
 * @param {string} days
 * @returns {string}
 */
export function daysLabel(days) {
    const code = /** @type {Record<string, string>} */ ({ MFO: 'Mon and Fri only', MFX: 'Tue to Thu only', WO: 'Wed only' })[days];
    if (code || !/^(?:(?:Mon|Tue|Wed|Thu|Fri) ?)+$/.test(days ?? '')) return code ?? '';
    const list = days.split(' ');
    return `${list.length < 2 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`} only`;
}

/**
 * The route's name as a passenger would say it.
 * @param {Readonly<Record<string, string>>} stations
 * @param {string} station
 * @param {string} via
 * @returns {string}
 */
export function routeName(stations, station, via) {
    const name = stations[station] ?? station;
    return via ? `${name} ${viaWords(via)}` : name;
}

/**
 * An Aylesbury route in words — "via High Wycombe", "via Amersham" — or '' for a train with none. One copy, for
 * the route's name here and the journey answer's route beside a train (trains-render-journey.js → `renderJourney`).
 * @param {string} via  'H', 'A' or ''
 * @returns {string}
 */
export function viaWords(via) {
    return via === 'H' ? 'via High Wycombe' : via === 'A' ? 'via Amersham' : '';
}

/**
 * Where "check the journey planner" goes (v24.94): National Rail's planner takes a December date.
 * Address checked 23 Oct 2026. Here, not in trains-app.js, since v25.13 — the overview's `?` panel
 * links it too, and the panels read their values from the page's modules rather than retyping them.
 *
 * ── THE CAVEAT LINE IT USED TO SIT IN IS GONE (v25.13) ──────────────────────────────────────────
 *
 * A line beneath the tabs, on every view, worded by phase (`caveatWords`, v24.94): "December times
 * can still change" before the change, Christmas through the festive changes, "not live running"
 * after, "have ended" at the end. Owner, 2 Nov 2026, of the first: "Can we lose the December times
 * can still change card. This is the confirmed final timetable." It went in EVERY phase, not just
 * that one, because each later warning is already said on the page: "not live running" is the
 * overview's own first line in both tenses (`#trLead`), the Christmas changes have `#trFestive` (outside
 * the overview's fold since v25.20 — inside it, a second visit never saw it),
 * the end has `#trEnded` (with this link), and the `?` panel keeps the planner. A line that came
 * back on 13 December would have been a card the owner had just asked to lose. From the end of the
 * books, the lookup's answer and the station card also open with a line of their own, inside the
 * answer rather than beneath the tabs: both went on answering from the ended timetables in the
 * present tense (trains-render.js → `ENDED_NOTE`, whole-app check, Nov 2026).
 */
export const JOURNEY_PLANNER_URL = 'https://www.nationalrail.co.uk/journey-planner/';

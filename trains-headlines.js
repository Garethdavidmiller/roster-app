// @ts-check
/**
 * trains-headlines.js — PURE: "what's changing", the Trains page's headline list. One line per
 * station, the biggest change first, worded so a colleague can repeat it to a customer.
 *
 * Every figure is read through trains-stations.js — one real day (trains-weekdays.js), December answered only
 * where it can be known (`decemberKnown`) — and this module decides only which changes make a line,
 * how a line is worded, and which lines fold into another's (`foldSameTrains`). The page renders the
 * result (trains-render.js → `renderHeadlines`).
 */

import { serviceMinutes, compareRoutes } from './trains-change.js';
import { STATION_ORDER } from './trains-data.js';
import { callsOf, decemberKnown, endingAt, summarise, lineOf, stationTrains } from './trains-stations.js';
import { aRealDay, onWeekday, runsOn, WEEKDAYS } from './trains-weekdays.js';
import { hourChanged, minutesMoved, rateWords, minutesWords, andList, EDGE_SHIFT_MIN } from './trains-verdict.js';

/** @typedef {import('./trains-change.js').TrainRow} TrainRow */

/**
 * The biggest changes, ranked, as sentences a colleague can repeat to a customer — "the five you'll be asked
 * about". CONSEQUENCE FIRST: "5 more trains a day to Aylesbury (46, was 41)", never "Aylesbury: 46 trains a
 * day (was 41)", which leaves the reader the arithmetic. One line per station, ranked by its biggest change, opening
 * with the fact its station card opens with (`changeParts`) and the rest as clauses; a station a line runs ON to
 * is folded into its line's sentence, and so is a station whose change is made of a destination's own trains; a
 * station most trains run through is compared by the trains that end there, and the line says so. Only stations
 * whose December can be answered are considered.
 * @typedef {{ kind: string, named: string, tail: string, tone: 'more'|'less'|'moved', score: number, brief?: string, note?: string }} HeadlinePart
 *   named — the clause when it opens the sentence (it carries the station's name); tail — as a
 *   later clause, when the name has already been said; brief / note — the opening clause for the
 *   screen (v24.92): the sentence without its figures, and the figures alone ("47, was 41")
 * @typedef {{ crs: string, tone: 'more'|'less'|'moved', score: number, parts: HeadlinePart[], text: string, lead: string, tails: string[], route: 'new'|'gone'|null, delta: number, sig: Set<string> }} Headline
 *   sig — the trains the station's change is made of: '+' and the December train for each new one,
 *   '-' and today's for each that goes, so two stations' changes can be compared train for train;
 *   lead / tails — a headline with no parts (a new or withdrawn direct service) keeps its sentence
 *   here, and the clauses a fold adds to it; route says which of the two it is; delta — the
 *   station's change in trains a day, for the chip
 *
 * ON SCREEN A HEADLINE IS A LEAD AND ITS DETAIL (v24.92). `text` is still the whole sentence — what a
 * test pins and a screen reader hears — but a row that was six lines of bold on a phone now opens
 * with its one bold clause, `lead` ("6 more trains a day to Aylesbury"), and carries the figures and
 * every further clause beneath it as `detail` ("47, was 41 · they also stop at …"). `chip` is the
 * words for the coloured chip: the change in trains a day where there is one ("+6 a day"), which
 * scans down a list the way seven green "More trains" did not, else the kind of change.
 * @param {TrainRow[]} nowRows   leaving Marylebone, one day
 * @param {TrainRow[]} decRows
 * @param {Readonly<Record<string, string>>} stations
 * @returns {{ crs: string, tone: 'more'|'less'|'moved', text: string, lead: string, detail: string, chip: string, score: number }[]}
 */
export function headlineChanges(nowRows, decRows, stations) {
    // One real day (the header): a Mondays-and-Fridays train and its Tuesday-to-Thursday partner are one
    // train — counted twice, they put Haddenham's weekday at 44. The days a fold must hold on: each weekday,
    // its exceptions settled, where the rows have any — a headline names no day, so a station joins another's
    // sentence only if its trains are that station's on every one of them (`sig` below). One day where they
    // have none, and each set of trains read once (a Monday runs the trains a Friday does).
    const runs = (/** @type {typeof WEEKDAYS[number]} */ d) => [...nowRows, ...decRows].map(r => runsOn(r[3], d) ? 1 : 0).join('');
    const days = [...nowRows, ...decRows].some(r => r[3])
        ? WEEKDAYS.filter((d, i) => WEEKDAYS.findIndex(e => runs(e) === runs(d)) === i).map(d => [onWeekday(nowRows, d), onWeekday(decRows, d)])
        : [[nowRows, decRows]];
    const paired = days.map(([n, d]) => compareRoutes(n, d));
    nowRows = aRealDay(nowRows);
    decRows = aRealDay(decRows);
    const places = new Set([...nowRows, ...decRows].flatMap(callsOf));
    /** @type {Headline[]} */
    const out = [];
    for (const crs of places) {
        const known = decemberKnown(nowRows, decRows, crs);
        const eNow = known ? nowRows : endingAt(nowRows, crs), eDec = known ? decRows : endingAt(decRows, crs);
        if (!known && !eNow.length && !eDec.length) continue;
        const now = summarise(eNow, crs, 'dep'), dec = summarise(eDec, crs, 'dep');
        const name = stations[crs] ?? crs;
        // A train is its time, its end and its days: one minute can be two trains — today's weekday 17:37
        // runs to Snow Hill on Mondays and Fridays and to Princes Risborough on the other days. Which trains
        // join this station and which leave it is the station card's own answer (`stationTrains`), the line's
        // pairing read here; paired again by nearest time across every route, Bicester North lost two trains
        // that run on to Stourbridge without calling there. Read on every weekday and put together: on a
        // Monday High Wycombe also swaps a train, so its three more a day are not only Banbury's there.
        const sig = changedTrains(days, paired, crs, known);
        if (known && !now.total && dec.total) {
            out.push({ crs, tone: 'more', score: 100 + dec.total, parts: [], sig, text: '', tails: [], route: 'new', delta: dec.total, lead: dec.total === 1
                ? `A new direct train to ${name}, the ${dec.first}` : `New direct trains to ${name}: ${dec.total} a day` });
            continue;
        }
        if (known && now.total && !dec.total) {
            out.push({ crs, tone: 'less', score: 100 + now.total, parts: [], sig, text: '', tails: [], route: 'gone', delta: -now.total, lead: `No more direct trains to ${name}` });
            continue;
        }
        const parts = changeParts(now, dec, name);
        if (!parts.length) continue;
        if (!known) parts.push({ kind: 'ending', named: '', tail: 'counting only the trains that end there', tone: 'moved', score: 0 });
        // The lead is the card's first fact (`changeParts`); the station ranks by its biggest change, as before.
        out.push({ crs, tone: parts[0].tone, score: Math.max(...parts.map(p => p.score)), parts, sig, text: '', lead: '', tails: [],
            route: null, delta: dec.total - now.total });
    }
    foldOnward(out, nowRows, decRows, stations);
    foldSameTrains(out, nowRows, decRows, stations);
    for (const h of out) {
        if (h.parts.length) {
            h.text = h.parts[0].named + h.parts.slice(1).map(p => `; ${p.tail}`).join('');
            h.lead = h.parts[0].brief ?? h.parts[0].named;
            h.tails = [...(h.parts[0].note ? [h.parts[0].note] : []), ...h.parts.slice(1).map(p => p.tail)];
        } else h.text = h.lead + h.tails.map(t => `; ${t}`).join('');
    }
    return out.sort((a, b) => b.score - a.score || a.text.localeCompare(b.text))
        .map(({ crs, tone, text, lead, tails, route, delta, score }) => ({ crs, tone, text, lead, detail: tails.join(' · '), chip: headlineChip(tone, route, delta), score }));
}

/**
 * The trains one station's change is made of (`Headline.sig`), read on every weekday given: '+' and the December train
 * for each that joins the station, '-' and today's for each that leaves it — the station card's own pairing
 * (`stationTrains`), on the line's pairing where December is known, else on the trains that end there.
 * @param {TrainRow[][][]} days  each weekday's [today's rows, December's rows]
 * @param {import('./trains-change.js').RouteChange[][]} paired  `compareRoutes` of each of those days
 * @param {string} crs
 * @param {boolean} known  December is known at the station (`decemberKnown`)
 * @returns {Set<string>}
 */
function changedTrains(days, paired, crs, known) {
    return new Set(days.flatMap(([n, d], i) => known ? stationTrains(n, d, crs, 'dep', paired[i])
        : stationTrains(endingAt(n, crs), endingAt(d, crs), crs, 'dep'))
        .flatMap(t => !t.now && t.dec ? [`+${t.dec} ${t.decTo}`] : t.now && !t.dec ? [`-${t.now} ${t.nowTo} ${t.days}`] : []));
}

/**
 * One station's changes as clauses, IN THE STATION CARD'S ORDER (`verdictFor`, trains-verdict.js): the daytime hour,
 * then the trains a day, then the minutes past the hour, then the last train. The first is the headline's lead, so a
 * headline and the card it opens never lead with different facts (owner, 15 Dec 2026: ranked by score, "leave at :10
 * past the hour" led a headline whose card opened "2 more trains a day"). Each part's `score` ranks the STATION among
 * the others — its biggest change — and no longer orders its own clauses.
 * @param {import('./trains-stations.js').StationSummary} now
 * @param {import('./trains-stations.js').StationSummary} dec
 * @param {string} name  the station's name
 * @returns {HeadlinePart[]}
 */
function changeParts(now, dec, name) {
    /** @type {HeadlinePart[]} */
    const parts = [];
    const hour = hourChanged(now, dec);
    if (hour) {
        const more = dec.daytime > now.daytime;
        const tail = `${rateWords(dec)} in the daytime (was ${rateWords(now, { short: true })})`;
        const step = now.typical !== null && dec.typical !== null ? Math.abs(dec.typical - now.typical) : 1;
        parts.push({ kind: 'hour', named: `${more ? 'More' : 'Fewer'} trains to ${name}: ${tail}`, tail, tone: more ? 'more' : 'less', score: 80 + step,
            brief: `${more ? 'More' : 'Fewer'} trains to ${name}: ${rateWords(dec)} in the daytime`, note: `was ${rateWords(now, { short: true })}` });
    }
    const gained = dec.total - now.total;
    if (Math.abs(gained) >= 2) {
        const more = gained > 0, n = Math.abs(gained);
        parts.push({ kind: 'daily', named: `${n} ${more ? 'more' : 'fewer'} trains a day to ${name} (${dec.total}, was ${now.total})`,
            tail: `${n} ${more ? 'more' : 'fewer'} a day (${dec.total}, was ${now.total})`, tone: more ? 'more' : 'less', score: 40 + n,
            brief: `${n} ${more ? 'more' : 'fewer'} trains a day to ${name}`, note: `${dec.total} a day, was ${now.total}` });
    }
    if (!hour && minutesMoved(now, dec)) {
        const tail = `leave at ${minutesWords(dec.minutes)} past the hour (was ${minutesWords(now.minutes)})`;
        parts.push({ kind: 'minutes', named: `Trains to ${name} ${tail}`, tail, tone: 'moved', score: 60,
            brief: `Trains to ${name} leave at ${minutesWords(dec.minutes)} past the hour`, note: `was ${minutesWords(now.minutes)}` });
    }
    if (now.last && dec.last && Math.abs(serviceMinutes(dec.last) - serviceMinutes(now.last)) >= EDGE_SHIFT_MIN) {
        // Never "now": read before the change, "Last train to Hatton now 21:02" named a train that
        // does not stop there yet (v24.83). Later/earlier says which way, true on either side of it.
        const later = serviceMinutes(dec.last) > serviceMinutes(now.last) ? 'Later' : 'Earlier';
        parts.push({ kind: 'last', named: `${later} last train to ${name}: ${dec.last} (was ${now.last})`, tail: `${later.toLowerCase()} last train, ${dec.last} (was ${now.last})`, tone: 'moved', score: 30,
            brief: `${later} last train to ${name}: ${dec.last}`, note: `was ${now.last}` });
    }
    return parts;
}

/**
 * A station a line runs ON to (Snow Hill, Stourbridge, the Parkway) is part of its line's story, not a second one:
 * "3 more trains a day to Snow Hill" are three of Moor Street's own new trains, counted again. Folded into the line's
 * sentence, straight after the daily count it qualifies.
 * @param {Headline[]} out   changed in place: an onward station folded into its line is removed
 * @param {TrainRow[]} nowRows
 * @param {TrainRow[]} decRows
 * @param {Readonly<Record<string, string>>} stations
 */
function foldOnward(out, nowRows, decRows, stations) {
    for (const h of [...out]) {
        const line = lineOf(h.crs);
        if (!line || line.station === h.crs) continue;
        const parent = out.find(p => p.crs === line.station);
        if (!parent) continue;
        // The clause below carries a daily count and nothing else, so anything more the onward station says
        // must already be its line's own words (the same last train is one fact). Otherwise it keeps its own
        // line, or a Snow Hill last train the line's sentence does not mention would go with it.
        if (!h.parts.every(p => p.kind === 'daily' || parent.parts.some(q => q.kind === p.kind && q.tail === p.tail))) continue;
        const before = summarise(nowRows, h.crs, 'dep'), after = summarise(decRows, h.crs, 'dep');
        const short = line.onward.find(o => o.station === h.crs)?.short ?? stations[h.crs] ?? h.crs;
        const diff = after.total - before.total;
        if (diff) {
            const n = Math.abs(diff);
            const tail = `${n} ${diff > 0 ? 'more' : 'fewer'} ${n === 1 ? 'goes' : 'go'} on to ${short} (${after.total}, was ${before.total})`;
            if (parent.parts.length) {
                const at = parent.parts.findIndex(p => p.kind === 'daily');
                parent.parts.splice(at === -1 ? parent.parts.length : at + 1, 0, { kind: 'onward', named: '', tail, tone: 'moved', score: 0 });
            } else parent.tails.push(tail);
        }
        out.splice(out.indexOf(h), 1);
    }
}

/**
 * The words on a headline's chip. A new or withdrawn direct service is named as such (its count is the whole
 * service); a line about times moving says "New times", which holds on either side of the change; otherwise
 * the change in trains a day, signed, and the kind of change only when the count did not move.
 * @param {'more'|'less'|'moved'} tone
 * @param {'new'|'gone'|null} route
 * @param {number} delta
 * @returns {string}
 */
function headlineChip(tone, route, delta) {
    if (route === 'new') return 'New route';
    if (route === 'gone') return 'No direct trains';
    // No tense: "Times move" read as still to come weeks after the change (Trains review, Nov 2026).
    if (tone === 'moved') return 'New times';
    if (delta) return `${delta > 0 ? '+' : '−'}${Math.abs(delta)} a day`;
    return tone === 'less' ? 'Fewer trains' : 'More trains';
}

/**
 * ONE STORY, ONE LINE. With every December stop known, a new train would be counted again at every station it
 * calls at — the same six Amersham-line trains told five times ("6 more trains a day to Amersham", "… to
 * Aylesbury", "… to Great Missenden"). So a station whose change is made ENTIRELY of a destination's trains
 * joins that destination's sentence by name, and its own line goes:
 *   - the destination is a station trains END at, further along the books' order: the place a
 *     passenger is told the train is going, never a station it passes on the way;
 *   - "they also stop at" only when the two changes are the same trains. A station with only some of
 *     them reads "5 of them also stop at", so its own count is still in the sentence — and only when
 *     both changes run one way, or "them" would count a train that goes;
 *   - nothing the station's own line said is lost: it folds only when every clause of it is a daily
 *     count, or a clause the destination's sentence states word for word — every time here is at
 *     Marylebone, so the same words are the same fact. Haddenham keeps its Saturday line — 3 an
 *     hour, was 2 — though its new trains are Birmingham's.
 * A new or withdrawn direct service never folds: it is the news. And the trains are the station card's own
 * (`stationTrains`), read on every weekday: a headline names no day, so a station whose change is a
 * destination's trains on a Tuesday but swaps a train of its own on a Monday keeps its line.
 * @param {Headline[]} out   changed in place: folded stations removed, named in their destination's line
 * @param {TrainRow[]} nowRows
 * @param {TrainRow[]} decRows
 * @param {Readonly<Record<string, string>>} stations
 */
function foldSameTrains(out, nowRows, decRows, stations) {
    const ends = new Set([...nowRows, ...decRows].map(r => r[1]));
    const rank = new Map(STATION_ORDER.map((c, i) => [c, i]));
    const along = (/** @type {string} */ crs) => rank.get(crs) ?? -1;
    const oneWay = (/** @type {Headline} */ h) => [...h.sig].every(x => x[0] === (h.tone === 'more' ? '+' : '-'));
    const foldsInto = (/** @type {Headline} */ h, /** @type {Headline} */ y) => y !== h && y.tone === h.tone
        && ends.has(y.crs) && along(y.crs) > along(h.crs)
        && [...h.sig].every(x => y.sig.has(x)) && (h.sig.size === y.sig.size || (oneWay(h) && oneWay(y)))
        && h.parts.every(p => p.kind === 'daily' || y.parts.some(q => q.kind === p.kind && q.tail === p.tail));
    /** @type {Map<Headline, Headline>} */
    const host = new Map();
    for (const h of out) {
        if (h.tone === 'moved' || !h.parts.length || !h.sig.size) continue;
        // The tightest fit: the fewest trains, then the furthest along — the end of the line they run to.
        const best = out.filter(y => foldsInto(h, y)).sort((a, b) => a.sig.size - b.sig.size || along(b.crs) - along(a.crs))[0];
        if (best) host.set(h, best);
    }
    // "Further along" makes every chain end; the bound keeps a later edit from turning a wrong answer into a hang.
    const top = (/** @type {Headline} */ h) => {
        let y = h;
        for (let i = 0; i < out.length && host.has(y); i++) y = /** @type {Headline} */ (host.get(y));
        return y;
    };
    /** @type {Map<Headline, Headline[]>} */
    const joined = new Map();
    for (const h of host.keys()) joined.set(top(h), [...(joined.get(top(h)) ?? []), h]);
    for (const [y, hs] of joined) {
        const clauses = alsoClauses(y, hs.sort((a, b) => along(a.crs) - along(b.crs)), stations);
        if (y.parts.length) {
            // Straight after the count it qualifies, before a line's onward clause: "they" is that count's trains.
            const daily = y.parts.findIndex(p => p.kind === 'daily');
            y.parts.splice(daily === -1 ? 1 : daily + 1, 0, ...clauses.map(tail => /** @type {HeadlinePart} */ ({ kind: 'also', named: '', tail, tone: 'moved', score: 0 })));
        } else y.tails.push(...clauses);
    }
    for (const h of host.keys()) out.splice(out.indexOf(h), 1);
}

/**
 * The clauses naming the stations folded into a destination's line (`foldSameTrains`), grouped by how many of its
 * trains each shares — all of them first ("they also stop at Amersham and Great Missenden"), then "2 of them also stop
 * at Harrow-on-the-Hill". Trains that GO are not given a tense: "they also stopped at" read, before the change, as if
 * trains still running had gone, and the list is read on both sides of it. The station is named losing them instead,
 * which holds on either side, as "Later last train" does.
 * @param {Headline} y   the destination's headline
 * @param {Headline[]} hs  the stations folded into it, in the books' order
 * @param {Readonly<Record<string, string>>} stations
 * @returns {string[]}
 */
function alsoClauses(y, hs, stations) {
    /** @type {Map<number, string[]>} how many of the destination's trains each station shares — all of them first */
    const shares = new Map();
    for (const h of hs) {
        const k = h.sig.size === y.sig.size ? Infinity : h.sig.size;
        shares.set(k, [...(shares.get(k) ?? []), stations[h.crs] ?? h.crs]);
    }
    return [...shares.entries()].sort((a, b) => b[0] - a[0]).map(([k, names]) => {
        const all = k === Infinity;
        if (y.tone === 'less') {
            return `${andList(names)} ${names.length > 1 ? 'lose' : 'loses'} ${all ? (y.sig.size === 1 ? 'it' : 'them') : `${k === 1 ? 'one' : k} of them`} too`;
        }
        const who = all ? (y.sig.size === 1 ? 'it' : 'they') : `${k === 1 ? 'one' : k} of them`;
        const plural = all ? y.sig.size > 1 : k > 1;
        return `${who} also ${plural ? 'stop' : 'stops'} at ${andList(names)}`;
    });
}

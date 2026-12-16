// @ts-check
/**
 * trains-station-search.js — PURE: finding a station from what somebody types, the way people type one —
 * "wyc", "moor st", "bham", the initials "hw", the code — and the stations a town's name alone names
 * ("bicester"). The station box and Find a train (trains-question.js → `findStation`) both ask here, in one
 * order (`searchOrder`: busiest first on the timetable running), so Enter opens the same station in both.
 *
 * Its own module since 4 December 2026: trains-stations.js is the timetable seen from a station; this is
 * reading a name.
 */

import { callsOf } from './trains-stations.js';
import { aRealDay } from './trains-weekdays.js';

/** @typedef {import('./trains-change.js').TrainRow} TrainRow */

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

/**
 * A name or a query as the words a person types: lower case, "&" as "and", an apostrophe or full stop inside a word
 * dropped ("king's" is "kings", "st." is "st"), and EVERY OTHER MARK that is not a letter or a digit a gap between words
 * — a hyphen, a slash, a comma, a colon. Only the first two were taken out, so "denham:" stayed one word no name began
 * with, and Enter opened Haddenham & Thame Parkway, whose run-together name holds "denham" (the Trains audit, 15 Dec 2026).
 * @param {string} s
 * @returns {string[]}
 */
const words = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/['’‘`.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * A name as the words to compare WHOLE — `words`, joined by single spaces: "Haddenham & Thame Parkway" and
 * "haddenham and thame parkway:" are both "haddenham and thame parkway". The one copy: the station box (`matchStations`,
 * `townStations`) and Find a train (trains-question.js → `findStation`) compare names through it.
 * @param {string} s
 * @returns {string}
 */
export const nameWords = (s) => words(s).join(' ');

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
    const qWords = words(typed);
    // Nothing but punctuation is nothing typed: an empty word list "matches" every name.
    if (!qWords.length) return [];
    // The query as its words, so a mark typed after it ("wyc.", "denham:") is never part of the code or the fragment.
    const q = qWords.join(' ');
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
            : q.length >= 3 && nameWords(name).includes(q) ? 4      // "hw" is in SmetHWick; a fragment needs three letters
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
            if (nameWords(known) === q) whole = true;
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
    if (found.length < 2 || found.some(s => s.town !== town) || all.some(s => s.names.some(n => nameWords(n) === town))) return [];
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

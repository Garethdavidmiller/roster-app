// @ts-check
/**
 * trains-routes.js — which ROUTE a train runs, and which routes call at a station, so the new design can draw each
 * Chiltern route in its own colour, as a line map does (owner, 10 Dec 2026: "Trains needs redesigning in Satin. Too
 * much white and little use of colour"; and, asked whether routes may take a colour — reversing 8 Dec 2026's "routes and
 * proposals take no colour" for this page — "Yes, route colours").
 *
 * Owns: the five routes, a train's route from its far end and route code, and a station's routes from the trains that
 * call there. Pure: no DOM, no storage. The colours are the stylesheet's (trains.css, Satin's part, `--route-*`); this
 * module only names the route, and every place that shows a route's colour also says it in words (SATIN_DESIGN_LANGUAGE.md
 * §3.4 rule 6) — the column's "via Amersham", a change's "Oxford line" tag.
 *
 * FOUND FROM THE TIMETABLE, NEVER TYPED PER TRAIN: a train's route is its far end's place on the line (`STATION_ORDER`
 * runs the main line out to Oxford, then on to Birmingham, then the Amersham line), and its Aylesbury route code where it
 * has one — the same facts `stationBands` and `LINES` (trains-change.js) read. So a new timetable needs nothing here.
 */
import { STATION_ORDER, TIMETABLES } from './trains-data.js';
import { callsOf } from './trains-stations.js';

/** @typedef {'bham'|'oxford'|'aylh'|'ayla'|'local'} RouteKey */
/** @typedef {import('./trains-data.js').TrainRow} TrainRow */

/**
 * The routes, in the order a key lists them: the long-distance lines first, the stopping trains last.
 * `name` is the line in full; `tag` is what a tag beside a station's name says (Aylesbury's two read "via …", as the grid's
 * columns do). Every one is a reader's word for the line, not a timetable code.
 * @type {ReadonlyArray<Readonly<{ key: RouteKey, name: string, tag: string }>>}
 */
export const ROUTES = Object.freeze([
    Object.freeze({ key: /** @type {RouteKey} */ ('bham'), name: 'Birmingham line', tag: 'Birmingham line' }),
    Object.freeze({ key: /** @type {RouteKey} */ ('oxford'), name: 'Oxford line', tag: 'Oxford line' }),
    Object.freeze({ key: /** @type {RouteKey} */ ('aylh'), name: 'Aylesbury via High Wycombe', tag: 'via High Wycombe' }),
    Object.freeze({ key: /** @type {RouteKey} */ ('ayla'), name: 'Aylesbury via Amersham', tag: 'via Amersham' }),
    Object.freeze({ key: /** @type {RouteKey} */ ('local'), name: 'Stopping trains', tag: 'Stopping trains' }),
]);

const at = (/** @type {string} */ crs) => STATION_ORDER.indexOf(crs);
/** Where each stretch of the printed order starts: Oxford's stations, then Birmingham's, then the Amersham line's. A
 *  station the generator dropped would be -1 here and draw every train on the wrong line, so
 *  test/trains-routes.test.mjs holds all three in the order, in this order. */
const OXFORD_FROM = at('BIT'), BHAM_FROM = at('BCS'), AMERSHAM_FROM = at('HOH');

/**
 * The route a train runs, from its far end and its route code ('H' via High Wycombe, 'A' via Amersham, '' none).
 * Aylesbury trains are told apart by their code; Aylesbury Vale Parkway's run on along the Amersham line (they carry no
 * code: `LINES.AYSA`); a train ending on the main line short of Oxford and Birmingham — High Wycombe, West Ruislip,
 * Gerrards Cross, Princes Risborough — is a stopping train.
 * @param {string} end  the far end's station code
 * @param {string} [via]
 * @returns {RouteKey}
 */
export function trainRoute(end, via = '') {
    if (via === 'A') return 'ayla';
    if (via === 'H') return 'aylh';
    const i = at(end);
    if (i >= AMERSHAM_FROM) return 'ayla';
    if (i >= BHAM_FROM) return 'bham';
    if (i >= OXFORD_FROM) return 'oxford';
    return 'local';
}

/**
 * The routes whose trains call at a station, in `ROUTES` order — one for a station on one line (Banbury: the Birmingham
 * line), several where lines share track (High Wycombe: four). Read from the trains themselves, so a route that stops
 * calling somewhere leaves its list.
 * @param {ReadonlyArray<TrainRow>} rows  train rows ([time, end, via, days, stops]) — any day, either timetable
 * @param {string} crs
 * @param {(row: TrainRow) => string[]} callsOf  the stations a row calls at (trains-stations.js `callsOf`)
 * @returns {RouteKey[]}
 */
export function stationRoutes(rows, crs, callsOf) {
    const keys = new Set();
    for (const r of rows) if (r[1] === crs || callsOf(r).includes(crs)) keys.add(trainRoute(r[1], r[2]));
    return ROUTES.map(r => r.key).filter(k => keys.has(k));
}

/** A route's tag words. @param {RouteKey} key */
export const routeTag = (key) => ROUTES.find(r => r.key === key)?.tag ?? '';

/** @type {Map<string, RouteKey[]>|null} */
let atCache = null;
/**
 * The routes calling at a station, read once from every train on the page — both timetables, every day, both ways.
 * @param {string} crs
 * @returns {RouteKey[]}
 */
export function routesAt(crs) {
    if (!atCache) {
        atCache = new Map();
        const rows = Object.values(TIMETABLES).flatMap(t => Object.values(t).flatMap(d => [...d.dep, ...d.arr]));
        for (const c of STATION_ORDER) atCache.set(c, stationRoutes(rows, c, callsOf));
    }
    return atCache.get(crs) ?? [];
}

/**
 * A station's route tags: its line's colour and words where one or two lines call (Banbury: the Birmingham line;
 * Aylesbury: via High Wycombe and via Amersham), and the shared "Main line" where three or more do — High Wycombe's four
 * colours side by side said nothing a reader could use. Each tag is words first, the colour second.
 * @param {string} crs
 * @returns {string}
 */
export function routeTagsHtml(crs) {
    const keys = routesAt(crs);
    if (!keys.length) return '';
    const tags = keys.length > 2 ? '<span class="tr-route-tag" data-route="main">Main line</span>'
        : keys.map(k => `<span class="tr-route-tag" data-route="${k}">${routeTag(k)}</span>`).join('');
    return `<span class="tr-route-tags">${tags}</span>`;
}

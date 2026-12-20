// @ts-check
/**
 * trains-cards.js — paints each card of trains.html from the page's state: the overview, the changes list,
 * Find a train (the one lookup: a station and a time, or a time alone), the station picker and card, Last
 * trains and the stopping grid.
 *
 * trains-app.js keeps the page's STATE and wiring — which view is on screen, what a press changes, focus
 * after a redraw. Here, each card reads the timetables through trains-stations.js and trains-headlines.js,
 * takes its words from trains-render.js, and is written to the page; nothing here decides what is on screen
 * or reads the network.
 *
 * Every painter reads `phase()` afresh, never a value kept from an earlier render, so a page left open over
 * the change turns with it (trains-app.js → "On and after the change"). Every HTML write goes through
 * `setHTML`, which skips an unchanged region, so a live region is not announced again for a press that did not change it.
 */

import { routeTagsHtml } from './trains-routes.js';
import { lsGet, lsSet } from './ls.js';
import { TIMETABLES, STATIONS, CHANGE_DATE, FURTHER_CHANGES_UNTIL, LEAF_FALL, TIMETABLE_DATES as DATES } from './trains-data.js';
import { daysUntil, timetablePhase, dateWords, railwayToday, londonNow, serviceMinutes, JOURNEY_PLANNER_URL, RAILWAY_DAY_LAST, inSmallHours, smallHoursNow, clockOf, trainsNear } from './trains-change.js';
import { parseQuestion, questionText, findStation } from './trains-question.js';
import { journeyDateAt, journey, isoDate, dayDate, dayWord, dayKindAsked, dayKindOf, timetableOn, railwayDateAsked, addDays, nightEnd, christmasTrain, runsIntoChristmas, rowsOn } from './trains-journey.js';
import { stationView, stoppingGrid, stopsKnown, stationBands, lastTrains } from './trains-stations.js';
import { busiestStations, matchStations, searchOrder } from './trains-station-search.js';
import { headlineChanges } from './trains-headlines.js';
import { sayLookup } from './trains-status.js';
import { renderHeadlines, renderStation, renderGrid, renderLookup as lookupHtml, renderTotals, renderPicks, renderLastTrains, DAYTIME, DAY_NAMES,
    leadWords, furtherChangesShort, partialStopsNote } from './trains-render.js';
import { holidayOf, referenceOf } from './trains-service-day.js';
import { renderJourney, renderChoice, renderNoStation, renderWhichStation, timeHint, journeyHint, CHRISTMAS_ANSWER, holidayNote, pastBooksAnswer, unreadNote,
    NO_TRAINS_CHRISTMAS } from './trains-render-journey.js';
/** The overview's first words on Christmas Day, when no Chiltern train runs: the answer's own sentence (`NO_TRAINS_CHRISTMAS`),
 *  said of today — one fact typed once, so the two cannot come to say different things (Trains audit, 15 Dec 2026). Were its
 *  words ever reworded so " on " no longer fits, the replace does nothing and the sentence is still true. */
const NO_TRAINS_TODAY = NO_TRAINS_CHRISTMAS.replace(' on ', ' today, ');

/** @typedef {'SX'|'SO'|'SU'} Day */
/** @typedef {'dep'|'arr'} Dir */
/** @typedef {'changes'|'stations'|'grid'} View */
/**
 * @typedef {object} PageState
 * @property {Day} day
 * @property {View} view
 * @property {string|null} station   the station on the Stations view
 * @property {Dir} sdir              going there, or coming back
 * @property {'now'|'dec'} grid      which basic hour the grid shows
 * @property {boolean} allHeads      the changes list expanded
 * @property {boolean} allTrains     a station's unchanged trains shown too
 * @property {boolean} showTrains    a station's "Train by train" list open — kept as the direction, day or station changes
 * @property {boolean} pickerOpen    the station search and chips are on screen (always, until a station is chosen)
 * @property {number|null} gridCol   the grid column whose stops alone are shown
 */

/**
 * Whether every December train carries its stops — true since v24.80, when Chiltern's December books were parsed; false from a
 * stopless source. KEPT WHILE IT IS TRUE (owner, 15 Dec 2026): a future book may be published before its stops are, and then
 * the page says so — the overview's note (`#trPartial`, `partialStopsNote`), the changes list's `partial` and a grid that
 * opens on the timetable that has them (trains-app.js → `state.grid`). Each is reached from here and nowhere else, so with
 * every book's stops known, none of them shows.
 */
export const DEC_STOPS_KNOWN = Object.values(TIMETABLES.dec).every(d => d.dep.every(stopsKnown) && d.arr.every(stopsKnown));
/** Where the page is in the timetable's life, read fresh each render (trains-app.js's header): from the railway day, and
 *  the countdown's words from the calendar date — the two differ for three hours after midnight (`timetablePhase`).
 *  @param {Date} [now]  London's clock */
export const phase = (now = londonNow()) => timetablePhase(railwayToday(now), DATES, now);
/** The station this device looked at last: first among the chips, and what the page opens on once it opens on Stations. */
export const LAST_STATION_KEY = 'myb_trains_station';
/** The grid's two bands — the books' two lines — found from every row the page holds (trains-stations.js, `stationBands`). */
const BANDS = stationBands(Object.values(TIMETABLES).flatMap(t => Object.values(t).flatMap(d => [...d.dep, ...d.arr])));
/** The two whole-network answers, kept by day: they depend on nothing else, the tables never change while the page is
 *  open, and each was 40–75 ms of every press — on Stations, for a card that starts folded. */
const HEADLINES = new Map(), LAST = new Map();

/**
 * The Christmas caveat (#trFestive): the further changes Chiltern's books leave out, led on Christmas Day by "no trains
 * today".
 * @returns {string} HTML
 */
function festiveLine(/** @type {boolean} */ started) {
    // No Chiltern train runs on Christmas Day (owner, 28 Nov 2026): said first, on the day, over the books'
    // ordinary Friday — and only inside the festive weeks this note is worded for (the callers show it only then).
    // "Today" is the CALENDAR's: from 00:00 to 03:00 on the 26th the railway day is still the 25th, and by the
    // railway day the line stood on Boxing Day and was missing for Christmas Day's first three hours.
    const christmas = holidayOf(londonNow()) === 'Christmas Day' ? `<strong>${NO_TRAINS_TODAY}</strong> ` : '';
    // …and where those days' trains ARE, one tap away (owner, 14 Dec 2026): the line said what the page lacks and left
    // the colleague on the gateline to find the planner for themselves. SHORT (polish pass 2, 19 Dec 2026): it stood four
    // lines above the first train on a phone; why Chiltern's times are changing is the ? panel's (`furtherChangesShort`).
    return christmas + furtherChangesShort(CHANGE_DATE, FURTHER_CHANGES_UNTIL, started);
}

/** The countdown chip, the opening line, the notes that depend on the date, and the three totals. @param {ReturnType<typeof phase>} p */
export function renderOverview(p) {
    setText('trCountdown', p.countdown);
    setText('trLead', leadWords(CHANGE_DATE, p.started));
    setHTML(el('trTotals'), renderTotals(TIMETABLES));
    // The one caveat about missing stops, said once, here — and gone the day December's stops arrive.
    const partial = el('trPartial');
    if (partial) { partial.toggleAttribute('hidden', DEC_STOPS_KNOWN); partial.textContent = partialStopsNote(); }
    // Chiltern's further changes are not in its books; the note, worded from their dates, goes once they end.
    const festive = el('trFestive');
    // It stands under Next out's header (trains.html), the page's first card.
    if (festive) { festive.hidden = !p.festive; setHTML(festive, festiveLine(p.started)); }
    // "What changed … from 13 December" read as a change still going on; it happened ON the day (words review, Nov 2026).
    setText('trOverviewHint', p.started ? `What changed at Marylebone on ${dateWords(CHANGE_DATE)}` : `What changes at Marylebone from ${dateWords(CHANGE_DATE)}`);
    const ended = el('trEnded');   // the journey planner as a link; the static words named Chiltern's
    if (ended) { ended.hidden = p.phase !== 'ended'; setHTML(ended, `<strong>Both timetables on this page have ended.</strong> Check <a href="${JOURNEY_PLANNER_URL}" target="_blank" rel="noopener noreferrer">the journey planner</a> for today’s trains.`); }
    setText('trGridNow', p.oldLabel);
    setText('trGridDec', p.newLabel);
}

/** The changes view: its list. @param {PageState} state */
export function renderChanges(state) {
    const day = TIMETABLES.now[state.day], dec = TIMETABLES.dec[state.day];
    setText('trChangesHint', `${DAY_NAMES[state.day]}, trains leaving Marylebone — biggest change first`);
    setHTML(el('trChanges'), renderHeadlines(HEADLINES.get(state.day) ?? HEADLINES.set(state.day, headlineChanges(day.dep, dec.dep, STATIONS)).get(state.day), { showAll: state.allHeads, partial: !dec.dep.every(stopsKnown) }));
}

/**
 * The journey box's station chips, under the box on a wide screen (trains.css shows them from 1024px): the
 * busiest stations of the timetable running, as the Stations tab offers them, each opening its station's card.
 * @param {PageState} state @param {ReturnType<typeof phase>} p
 */
export function renderJump(state, p) {
    const run = TIMETABLES[p.started ? 'dec' : 'now'][state.day];
    setHTML(el('trJumpPicks'), renderPicks(busiestStations(run.dep), { typed: false, selected: state.station, stations: STATIONS, last: lsGet(LAST_STATION_KEY) }));
}

/** The stopping grid. The day is named in the subtitle because the day tabs do not print. @param {PageState} state */
export function renderPattern(state) {
    const day = TIMETABLES.now[state.day], dec = TIMETABLES.dec[state.day];
    setText('trPatternHint', `${DAY_NAMES[state.day]}: the trains that leave at the same minutes in most hours from ${DAYTIME}, and where each one stops`);
    setHTML(el('trPattern'), renderGrid(stoppingGrid(day.dep), stoppingGrid(dec.dep), state.grid, STATIONS, { focus: state.gridCol, bands: BANDS }));
}

/** The search order on each timetable (`searchOrder`), worked out once: it depends only on the tables, which never change
 *  while the page is open. @type {Map<boolean, string[]>} */
const ORDER = new Map();
/** The last search's matches, so the chips and the line under them share one search per keystroke (Trains audit, 15 Dec 2026). */
let lastMatches = { key: '', found: /** @type {string[]} */ ([]) };

/**
 * The stations a typed search offers — up to six, in the order equal matches take on the timetable running.
 * @param {string} typed  trimmed, never ''
 * @param {boolean} started  the new timetable has started (`phase().started`)
 * @returns {string[]}
 */
function stationMatches(typed, started) {
    const key = `${started}|${typed}`;
    if (lastMatches.key === key) return lastMatches.found;
    const order = ORDER.get(started) ?? ORDER.set(started, searchOrder(TIMETABLES, started)).get(started);
    lastMatches = { key, found: matchStations(STATIONS, typed, 6, order) };
    return lastMatches.found;
}

/** The station chips alone — what typing in the station box changes. @param {PageState} state */
export function renderStationPicks(state) {
    const typed = /** @type {HTMLInputElement|null} */ (el('trStationInput'))?.value.trim() ?? '';
    // Equal matches in the search's order (`searchOrder`), on the timetable RUNNING, as the chips are: counted on today's
    // for good, they described a stopped one from 13 December.
    const started = phase().started;
    const offered = typed ? stationMatches(typed, started) : busiestStations(TIMETABLES[started ? 'dec' : 'now'][state.day].dep);
    setHTML(el('trStationPicks'), renderPicks(offered, { typed: !!typed, selected: state.station, stations: STATIONS, last: lsGet(LAST_STATION_KEY) }));
}

/** The Last trains card: every station's last train from Marylebone, now beside December, for the day chosen. @param {PageState} state */
export function renderLast(state) {
    const p = phase();
    setText('trLastHint', `${DAY_NAMES[state.day]}: the last train from Marylebone to every station`);
    setHTML(el('trLast'), renderLastTrains(LAST.get(state.day) ?? LAST.set(state.day, lastTrains(TIMETABLES.now[state.day].dep, TIMETABLES.dec[state.day].dep)).get(state.day),
        { stations: STATIONS, labels: { old: p.oldLabel, new: p.newLabel }, bands: BANDS, started: p.started }));
}

/** The chosen station's card. @param {PageState} state */
export function renderStationCard(state) {
    const name = state.station ? STATIONS[state.station] ?? state.station : null;
    setText('trStationTitle', name ?? 'Stations');
    // The lines that call at the station, in words and their colour (trains-routes.js).
    setHTML(el('trStationLines'), name && state.station ? routeTagsHtml(state.station) : '');
    // The subtitle says the day, which the day tabs cannot say on paper, and which way the card reads. Not the whole
    // journey: the title above it already names the station, and "London Marylebone → Birmingham Moor Street" wrapped
    // to two lines on a phone (owner, 20 Dec 2026, white space). The whole journey is still what the page SAYS
    // (`data-journey`, read by trains-status.js's statusLine).
    const hint = el('trStationHint');
    setText('trStationHint', !name ? 'Where is the customer going, or coming back from?'
        : `${DAY_NAMES[state.day]} · ${state.sdir === 'dep' ? 'from' : 'to'} London Marylebone`);
    if (hint) {
        if (name) hint.dataset.journey = `${DAY_NAMES[state.day]}, ${state.sdir === 'dep' ? `London Marylebone to ${name}` : `${name} to London Marylebone`}`;
        else delete hint.dataset.journey;
    }
    // The search box and the chips are for FINDING a station; under a chosen one they fold away, and
    // "Change station" stands in their place (the answer sat 266px below the station's name).
    const folded = !!state.station && !state.pickerOpen;
    const picker = el('trStationPicker');
    if (picker) picker.hidden = folded;
    const change = el('trStationChange');
    if (change) change.hidden = !folded;
    const meta = el('trStationMeta');
    if (meta) meta.hidden = !name;
    const dirs = el('trStationDir');
    if (dirs) dirs.hidden = !state.station;
    const p = phase();
    if (!state.station) {
        // Not "Pick a station above" when what was typed matched none, so there is nothing above to pick: the chips' own
        // line says how to find one then (`renderPicks`). The matches the chips were just drawn from (`stationMatches`).
        const typed = /** @type {HTMLInputElement|null} */ (el('trStationInput'))?.value.trim() ?? '';
        const none = !!typed && !stationMatches(typed, p.started).length;
        // Typing already begun, "or start typing its name" asked for what was being done (polish pass 1, 19 Dec 2026).
        setHTML(el('trStation'), none ? '' : `<p class="card-explainer tr-lead tr-pick-hint">${typed ? 'Pick a station above.' : 'Pick a station above, or start typing its name.'}</p>`);
        return;
    }
    lsSet(LAST_STATION_KEY, state.station);   // remembered for the chips, and for where the page opens once it opens on Stations
    const view = stationView(TIMETABLES.now[state.day][state.sdir], TIMETABLES.dec[state.day][state.sdir], state.station, state.sdir, { change: CHANGE_DATE, started: p.started });
    const leaf = state.sdir === 'arr' && LEAF_FALL.stations.includes(state.station) && daysUntil(railwayToday(), LEAF_FALL.until) >= 0;
    setHTML(el('trStation'), renderStation(view, { stations: STATIONS, dir: state.sdir, showTrains: state.showTrains, allTrains: state.allTrains,
        labels: { old: p.oldLabel, new: p.newLabel }, started: p.started, ended: p.phase === 'ended',
        leafFall: leaf ? { minutes: LEAF_FALL.minutes, until: dateWords(LEAF_FALL.until) } : null }));
}

/**
 * A time with its a.m. or p.m. still to come: "5.15 ", "5 ". The answer the box gave a keystroke ago stands
 * until the tail is typed — else "5 " put the hint, "Type a time like…", up on the way to "5 pm", and the
 * polite live region read it out. A tail begun, "5.15p" or "515a", is no longer pending: it is a time
 * (`parseTypedTime`), answered as one (kept pending, "5.15p" left a 05:15 answer up beneath it). Only an hour
 * that CAN take a.m. or p.m. (1 to 12): "17:15 " is not waiting for anything.
 * @param {string} raw  the box's value, untrimmed — a trailing space is part of the question
 * @returns {boolean}
 */
export function amPmPending(raw) {
    // The time may follow a station since the two lookups became one: "aylesbury 5 " waits as "5 " does.
    const m = String(raw).trimStart().match(/(?:^|[\s,])(\d{1,2})(?:[:.]?\d{2})?\s+$/);
    if (!m) return false;
    const h = Number(m[1]);
    return h >= 1 && h <= 12;
}

/** The day the lookup last answered for: a kept answer is kept only for the same day. @type {string|null} */
let lookupDay = null;
/** What the lookup last answered — the box, the day, the date and, for "the next train", the minute — so a redraw
 *  of the page that changes none of them is not worked out again (the time alone is 40–75 ms). @type {string} */
let lookupKey = '';

/**
 * THE ONE LOOKUP (owner, Nov 2026: "bring the existing time and station lookups together"). One box takes
 * where the customer is going and, if they say, when — "Aylesbury, after 17:15" — and answers with the first
 * train there (trains-question.js, trains-journey.js, trains-render-journey.js → `renderJourney`). A TIME ALONE is answered "what
 * happens to the 17:15?", the two timetables side by side for the day chosen (`lookupHtml`).
 *
 * The journey is for a DATE: the day the question names ("tomorrow", "on Saturday": `dayDate`), else today's
 * railway day while the day chosen is today's kind, else the next date of the kind chosen (`journeyDate`) —
 * and from now, today, when no time is given. In the small hours a time typed that has gone on the railway
 * day is the next one to come (`journeyDateAt`): at 01:00, "after 08:00" is this morning's.
 *
 * "THE NEXT TRAIN" COUNTS THE MINUTE NOW: a train leaving at 17:30 is still the answer at 17:30:40 — it may
 * be at the platform — and is gone from 17:31:00, when the page's redraw comes on the minute (trains-app.js →
 * `onEachMinute`).
 * @param {PageState} state
 */
export function renderLookup(state, { submit = false } = {}) {
    answerLookup(state, submit);
    sayLookup();   // the answer's first lines, to a screen reader, when they changed (trains-status.js)
}

/**
 * The question the answer on screen is for, trimmed — '' when the box is clear. An answer is kept for an
 * a.m./p.m. still to come only when it is THIS question's: "Banbury 5.15 ", typed over "Aylesbury" and
 * Entered, must not leave Aylesbury's 17:30 beneath it.
 */
let answeredFor = '';

/**
 * @param {PageState} state
 * @param {boolean} submit  Enter was pressed: answer the box as it stands, trimmed, never wait for an a.m. or p.m.
 */
function answerLookup(state, submit) {
    const raw = /** @type {HTMLInputElement|null} */ (el('trLookupInput'))?.value ?? '';
    const typed = raw.trim();
    const result = el('trLookupResult');
    // An a.m./p.m. still being typed keeps the answer on screen (`amPmPending`) — for the day it answered,
    // and only when there is one: a day tab pressed meanwhile, or a box empty until now, answers afresh. Only
    // THIS question's answer is kept; another's is cleared (`answeredFor`). Enter answers at once (`submit`).
    if (!submit && amPmPending(raw) && lookupDay === state.day && result?.innerHTML) {
        if (answeredFor === typed) return;
        answeredFor = ''; lookupKey = '';
        setHTML(result, '');
        return;
    }
    lookupDay = state.day;
    answeredFor = typed;
    const reading = readLookup(typed, state.day, londonNow());
    if (reading.key === lookupKey) return;   // nothing it answers from has changed: the answer on screen stands
    lookupKey = reading.key;
    if (!typed) { setHTML(result, ''); return; }
    setAnswer(result, answerTo(reading).html);
}

/**
 * Find a train's answer to a typed line — THE PAGE'S OWN PATH from the words to the HTML (`answerLookup` is only the box,
 * the a.m./p.m. wait and the write), with nothing read from the page, so a test asks it exactly as the box does and no copy
 * of it can drift (Trains check, 18 Dec 2026: a hand copy in the tests had dropped "leaving by", the clock and the unclear
 * comparison).
 * @param {string} typed  the box's value, trimmed
 * @param {Day} day  the day tab chosen
 * @param {Date} [now]  London's clock (`londonNow`)
 * @param {typeof TIMETABLES} [timetables]  the books: the real ones, unless a test hands in altered ones
 * @returns {{ html: string, journey: ReturnType<typeof journey>|null }} the answer, and the journey it was drawn from (none
 *   for a time alone, a station not found or a question that asks which was meant)
 */
export function lookupAnswer(typed, day, now = londonNow(), timetables = TIMETABLES) {
    return answerTo(readLookup(typed, day, now), timetables);
}

/** The search order on `timetables`, the real books' worked out once (`ORDER`). @param {typeof TIMETABLES} timetables @param {boolean} started */
const orderOn = (timetables, started) => timetables !== TIMETABLES ? searchOrder(timetables, started)
    : ORDER.get(started) ?? ORDER.set(started, searchOrder(TIMETABLES, started)).get(started);

/**
 * The question read, and the date it is for — the cheap half of the lookup, whose `key` names everything the answer is
 * worked out from, so a redraw that changes none of it is not worked out again (`answerLookup`).
 * @param {string} typed @param {Day} day @param {Date} now
 */
function readLookup(typed, day, now) {
    const today = railwayToday(now);
    // A 12-hour time is read as the next to come from now (`readTime`), and its date is the one it comes round on.
    const ask = parseQuestion(typed, now);
    const by = ask.cue === 'by' || ask.cue === 'leaveBy';   // a deadline: to arrive by, or to leave by
    // A day the question names ("tomorrow", "on Saturday") is the date, whatever the tab — the railway day, so its small
    // hours are the evening before's (`railwayDateAsked`); "today" and "tonight" are today's kind of day (`dayKindAsked`).
    const next = /^next\b/i.test(ask.dayText);   // "next Wednesday", asked on a Wednesday, is a week on (`dayDate`)
    // "Saturday night 12.30" is Saturday's own night, never the evening before's small hours (`Question.half`) — counted from
    // the railway day still running, so "Friday night 1:30" asked at 01:00 on Saturday is this night, not next week's.
    // "By 3am" is the small hours' end: "by 3am tomorrow" is tonight's last trains, never tomorrow night's.
    // And 03:00–04:59 "tonight" or on a "night" is the next morning, the next railway day (the Trains page check, 2 Dec 2026).
    const night = ask.half === 'night';
    const ref = night && ask.day !== 'tomorrow' ? today : now;
    // A deadline from 03:00 to 04:59 is that night's end (`nightEnd`), so it belongs to the evening before, as 02:59 does —
    // never the next morning: "by 4am tonight" is tonight's last trains.
    const named0 = railwayDateAsked(ask.day, night ? null : by && nightEnd(ask.time) ? RAILWAY_DAY_LAST : ask.time, ref, next);
    const lateNight = !(by && nightEnd(ask.time)) && (night || ask.day === 'tonight') && /^0[34]:/.test(ask.time ?? '');
    const named = named0 && lateNight ? addDays(named0, 1) : named0 ?? (lateNight && ask.day === 'tonight' ? addDays(today, 1) : null);
    const asked0 = dayDate(ask.day, ref, next);
    const askedOn = named && asked0 && isoDate(named) !== isoDate(asked0) && !lateNight ? addDays(named, 1) : named;
    const kind = named ? dayKindOf(named) : dayKindAsked(ask.day, now, day);
    const date = named ?? journeyDateAt(now, kind, ask.time, by || ask.clock, by);
    const isToday = isoDate(date) === isoDate(today);
    // A deadline gone today is tomorrow's question (`journeyDateAt`), and the answer says so.
    // (03:00 as a deadline is the night's end, never passed in the small hours — see `journeyDateAt`.)
    const passed = !named && by && !ask.clock && !nightEnd(ask.time) && isoDate(date) !== isoDate(journeyDateAt(now, kind, ask.time));
    const p = phase(now);
    // The calendar date too: "today" and "tomorrow" are the calendar's (`dayWord`), and turn at midnight. The minute, for
    // every question whose answer on today's date moves with it — by the SAME rule that decides whether the page's minute
    // redraws it (`followsClock`): kept apart, an unclear question was redrawn each minute and never worked out again, and
    // "Which did you mean?" stayed up after one reading had moved on (Trains audit, 15 Dec 2026).
    const key = JSON.stringify([typed, day, isoDate(today), isoDate(now), isoDate(date), p.phase, ask.time, followsClock(ask, now) && isToday ? clockOf(now) : '']);
    return { typed, now, today, ask, by, named, askedOn, kind, date, isToday, passed, p, key };
}

/**
 * A time alone for a date named past the books: no train for it, as a station's question says (`pastBooksAnswer`) — never
 * the ended books' trains listed under that date, "Tuesday 1 June" (an outside review of v30.19, 20 Dec 2026). '' for a
 * date the books cover, or none named: with no date the comparison stays, opened by "have ended" (`renderLookup`).
 * @param {Date|null} on  the railway day named @param {Date|null} fallsOn  the date the time falls on @param {Date} now
 * @returns {string} HTML
 */
function pastBooksOn(on, fallsOn, now) {
    return on && fallsOn && timetableOn(on, DATES).ended ? pastBooksAnswer(fallsOn, now) : '';
}

/**
 * The holiday note over a time alone's trains, on the date named ('' with none): which holiday they are a reference for, by the rule a station's answer uses (`referenceOf`;
 * trains-render-journey.js → `refOf`): the railway day they are filed under, or the date one of them LEAVES on. "00:01 on
 * 1 January" is filed under 31 December, so asking by the railway day alone said nothing of New Year's Day, while "Oxford
 * 00:01 on 1 January" did (an outside review of v30.19, 20 Dec 2026). The time asked counts as well as the trains listed
 * near it, so a window with no train still says what day the time falls on.
 * @param {Date|null} on  the railway day named, or null @param {string} at  the time asked
 * @param {import('./trains-change.js').TrainRow[]} nowRows @param {import('./trains-change.js').TrainRow[]} decRows
 * @returns {string} HTML
 */
function holidayNoteNear(on, at, nowRows, decRows) {
    if (!on) return '';
    const near = trainsNear(rowsOn(nowRows, on), rowsOn(decRows, on), at);
    return holidayNote(on, holidayOf(on) ?? [at, ...near.now.map(r => r[0]), ...near.dec.map(r => r[0])].map(dep => referenceOf(on, dep)).find(Boolean) ?? null);
}

/**
 * Is a time alone, with no day typed, answered for its DATE — the railway day a holiday, Christmas Eve's (whose trains
 * after midnight leave on Christmas Day), or a train asked for or listed near it leaving on a holiday (`holidayNoteNear`)?
 * At 23:50 on New Year's Eve "00:05" said nothing of New Year's Day, while "today 00:05" did (24h review, 20 Dec 2026).
 * @param {Date} bare the railway day the time falls in @param {string|null} at the time asked (null with none)
 * @param {typeof TIMETABLES} timetables @returns {boolean}
 */
function holidayNear(bare, at, timetables) {
    if (holidayOf(bare) || runsIntoChristmas(bare)) return true;
    const k = dayKindOf(bare);
    return !!at && !!holidayNoteNear(bare, at, timetables.now[k].dep, timetables.dec[k].dep);
}

/**
 * The answer to a question read (`readLookup`): the costly half.
 * @param {ReturnType<typeof readLookup>} reading
 * @param {typeof TIMETABLES} [timetables]
 * @returns {ReturnType<typeof lookupAnswer>}
 */
function answerTo({ typed, now, today, ask, by, named, askedOn, kind, date, isToday, passed, p }, timetables = TIMETABLES) {
    if (!typed) return { html: '', journey: null };
    if (!ask.place) {
        // A time alone, for the day it names ("Sunday 9am", "17:15 on Saturday"), else the day tab's, and on the timetable
        // that day runs: the day named was read and then answered for the tab's.
        // A date named — "today" too — is that date's trains: its weekday's only, and none on Christmas Day. "Today 10:00" is
        // the date 10:00 next comes round, as a station's question is (`journeyDateAt`): at 01:00 the railway day still
        // running is yesterday's, whose daytime has gone (the Trains page check, 2 Dec 2026).
        const at = ask.time;
        const todayWord = ask.day === 'today' || ask.day === 'tonight';
        // No day typed, with today's kind of day chosen, on the RAILWAY day's Christmas or Boxing Day: today's question too
        // — the books hold an ordinary day's trains, and on Christmas Day none run (00:00–03:00 on the 26th included).
        // Which date that is, as a station's question reads it (`journeyDateAt`): at 01:00 on the 26th, "17:30" is Boxing Day's.
        // And Christmas Eve's railway day, whose trains after midnight leave on Christmas Day (`runsIntoChristmas`; 4 Dec 2026:
        // "00:05" was the 00:05 to Banbury). Christmas Eve's railway day is dated too, so no train listed near midnight leaves
        // on Christmas Day (5 Dec 2026: "23:50" listed the 00:01 to Oxford and the 00:05 to Banbury).
        const bare = at ? journeyDateAt(now, kind, at) : today;
        const holidayToday = !named && !todayWord && kind === dayKindOf(today) && holidayNear(bare, at, timetables);
        const on = named ?? (todayWord && at ? journeyDateAt(now, dayKindOf(today), at) : holidayToday ? bare : null);
        const onKind = on ? dayKindOf(on) : kind;
        // The calendar date the time falls on: after midnight, the day after the railway day (`renderLookup`, `askedOn`).
        const fallsOn = on && at && inSmallHours(at) ? addDays(on, 1) : on;
        const started = on ? timetableOn(on, DATES).side === 'dec' : p.started;
        // A date's trains are those that run: none that leaves on Christmas Day (`christmasTrain`), so "today 23:55" on
        // Christmas Eve lists none after midnight.
        const runs = (/** @type {import('./trains-change.js').TrainRow[]} */ rows) => on ? rows.filter(r => !christmasTrain(on, r[0])) : rows;
        // A date typed that is NOT read — past the books, or no date at all ("30/2"; trains-question.js → `takeDates`): said
        // first, with how to ask for another day — never "Type a time like 17:15" when a time was typed with it (4 Dec 2026).
        // A date that IS read ("26 December", "Boxing Day") is the day named, as "Saturday" is.
        const dateSaid = unreadNote(ask.dateText);
        // A time that cannot be read says so after the date's sentence, so neither is lost ("24 December 5", as a station's
        // question does). Christmas Day's answer, by the rule a station's question asks too (`christmasTrain`;
        // trains-render-journey.js → `renderJourney`): the time typed leaves on Christmas Day — or, with no time, the date named
        // IS Christmas Day ("25 December" alone was answered "Type a time like 17:15"; the Trains check, 15 Dec 2026).
        // Words with neither a station nor a time ("last train", "tomorrow"): the station is what is missing, so both ways to
        // ask are said, not "Type a time like 17:15" alone (6 Dec 2026).
        return { journey: null, html: !at ? (on && christmasTrain(on, '') ? CHRISTMAS_ANSWER : dateSaid + (ask.timeText ? timeHint(ask.timeText, typed) : dateSaid ? '' : journeyHint()))
            : dateSaid + (on && christmasTrain(on, at) ? CHRISTMAS_ANSWER
            : pastBooksOn(on, fallsOn, now) || holidayNoteNear(on, at, runs(timetables.now[onKind].dep), runs(timetables.dec[onKind].dep))
            + lookupHtml({ at, day: onKind, nowRows: runs(timetables.now[onKind].dep), decRows: runs(timetables.dec[onKind].dep),
                started, ended: !on && p.phase === 'ended', labels: { old: p.oldLabel, new: p.newLabel }, change: CHANGE_DATE,
                stations: STATIONS, date: on, askedOn: fallsOn })) };
    }
    // Equal matches in the Stations tab's search order, on the timetable running (`searchOrder`); a town with two
    // stations is asked, never chosen (`which`).
    const found = findStation(ask.place, STATIONS, orderOn(timetables, p.started));
    if (found.which) return { journey: null, html: renderWhichStation(ask.place, found.which, STATIONS, [found.unused, ask.unread].filter(Boolean).join(' '), found.town) };
    if (!found.crs) return { journey: null, html: renderNoStation(ask.place, found.closest, STATIONS) };
    if (ask.timeText && !ask.time) return { journey: null, html: unreadNote(ask.dateText) + timeHint(ask.timeText, typed) };
    // A small-hours time to leave at, gone tonight: answered from now, and said so — tonight's trains after it have left, and
    // the coming day's first follows (`journeyDateAt`; external review, 2 Dec 2026).
    const gone = !!ask.time && !by && !ask.last && isToday && smallHoursNow(now) && inSmallHours(ask.time) && ask.time < clockOf(now);
    const at = gone ? clockOf(now) : ask.time ?? (isToday && !ask.last && !ask.first ? clockOf(now) : null);
    // Which way and what the time is, as typed (trains-question.js → `parseQuestion`): "from Aylesbury" comes back to
    // Marylebone, "by 17:15" is a deadline to arrive by, "leaving by 17:15" one to leave by, and a bare "before 17:15" is
    // answered as arriving by with leaving by offered (`either`). Leaf fall is the page's own (`LEAF_FALL`), as the station
    // card's is. On today's railway day a deadline offers only trains still to leave (`leaving`: the clock now).
    const ask0 = { crs: found.crs, date, timetables, dates: DATES, dir: ask.dir, by: ask.cue === 'by', leaveBy: ask.cue === 'leaveBy',
        arriveAfter: ask.cue === 'arriveAfter', last: ask.last, leaving: isToday ? clockOf(now) : null, leafFall: LEAF_FALL };
    const j0 = journey({ ...ask0, at });
    // An UNCLEAR question (trains-question.js → `Question.unclear`): both readings are looked up, and where they give different
    // trains the box asks which, never answers a guess; where they give the same train, that train is the answer (owner,
    // 4 Dec 2026). "First train to Aylesbury by 9am": the day's first, or the last there by 09:00. "Get to Aylesbury from 5pm":
    // leaving from 17:00, or arriving from it. Each reading's train is the one its answer would GIVE — a deadline missed gives
    // that day's next — and with no train for either, or on Christmas Day, the answer itself says so (review, 4 Dec 2026:
    // "by 7am on Sunday" asked, though both readings led to the 07:53; Christmas Day asked about trains that do not run).
    if (ask.unclear && ask.time && holidayOf(j0.date) !== 'Christmas Day') {
        // The "first train" reading as it would really be answered: today, once the day's first has left, the next from now
        // (`firstLeft`, below). Compared with the first of the day instead, "first train to Aylesbury by 9am" at 08:10 asked
        // which was meant, and both chips then gave the same train (Trains audit, 4 Dec 2026).
        const dayFirst = journey({ ...ask0, by: false, leaveBy: false, at: null });
        const firstGone = isToday && !!dayFirst.trains[0]?.dep && serviceMinutes(dayFirst.trains[0].dep) < serviceMinutes(clockOf(now));
        const other = ask.unclear === 'firstOrBy' ? (firstGone ? journey({ ...ask0, by: false, leaveBy: false, at: clockOf(now) }) : dayFirst)
            : ask.unclear === 'leaveOrBy' ? journey({ ...ask0, by: false, at })   // leaving London from the time
            : journey({ ...ask0, arriveAfter: ask.cue !== 'arriveAfter', at });
        const firstOf = (/** @type {typeof j0} */ x) => {
            const day = x.trains.length ? x : x.next?.trains.length ? x.next : null;
            return day ? `${isoDate(day.date)} ${day.trains[0].dep}` : '';
        };
        const a = firstOf(j0), b = firstOf(other);
        if (a && b && a !== b) {
            const crs = found.crs;
            // The day compared, kept in both chips: asked at noon, "by 9am" is tomorrow's, and the day's first train must be
            // tomorrow's too — "first train to Aylesbury" alone is today's (review, 4 Dec 2026).
            const dayText = ask.dayText || (isoDate(j0.date) === isoDate(now) ? '' : dayWord(j0.date, now) ?? '');
            const reading = (/** @type {Partial<import('./trains-question.js').Question>} */ q) => questionText(STATIONS[crs],
                { dir: ask.dir, cue: '', timeText: ask.timeText, dayText, halfText: ask.halfText, ...q });
            const asks = /** @type {[string, string]} */ (ask.unclear === 'firstOrBy' ? [reading({ first: true, timeText: '' }), reading({ cue: ask.cue, either: ask.either })]
                : [reading({ cue: 'after' }), reading({ cue: ask.unclear === 'leaveOrBy' ? 'by' : 'arriveAfter' })]);
            return { journey: null, html: renderChoice({ unclear: ask.unclear, crs, stations: STATIONS, dir: ask.dir, at: ask.time, leaveBy: ask.cue === 'leaveBy',
                either: !!ask.either, date: isoDate(j0.date) === isoDate(now) ? null : j0.date, others: found.others,
                asks, unused: [found.unused, ask.unread].filter(Boolean).join(' ') }) };
        }
    }
    // "First train to Aylesbury" today: the day's first — and, once it has left, said so, with the next from now (external
    // review, 3 Dec 2026: "first" was dropped, and the next train was offered as if asked for).
    // After midnight, "first train" with no day or time is this morning's: the railway day still running is yesterday's,
    // whose first has long gone ("The first train to Aylesbury, the 06:35, has left", Trains audit, 4 Dec 2026).
    const morning = ask.first && !ask.time && !named && isToday && smallHoursNow(now);
    const firstLeft = !morning && ask.first && isToday && j0.trains[0]?.dep && serviceMinutes(j0.trains[0].dep) < serviceMinutes(clockOf(now)) ? j0.trains[0].dep : '';
    const j = morning ? journey({ ...ask0, date: addDays(today, 1), leaving: null, at: null }) : firstLeft ? journey({ ...ask0, at: clockOf(now) }) : j0;
    return { journey: j, html: renderJourney(j, { crs: found.crs, stations: STATIONS, asked: ask.time && !gone ? 'time' : isToday && !morning && (!ask.first || firstLeft) ? 'now' : 'day', now, gone: gone ? ask.time ?? '' : '', firstLeft,
        others: found.others, unused: [found.unused, ask.unread].filter(Boolean).join(' '), guessed: ask.cue === 'guess', passed, either: !!ask.either,
        readAs: ask.readAs, dayAsked: named ? ask.dayText : '', dayTyped: ask.dayText, askedOn, halfTyped: ask.halfText }) };
}

/**
 * Whether the answer to `ask` moves on with the minute: "the next train from now" — a station with no time — and a
 * deadline, whose trains go as they leave and whose date turns once it has passed; an unclear question, whose two readings
 * are compared from the clock (`leaving`, `firstGone`); in the small hours, a station with a time, whose date turns once
 * that time has passed (`journeyDateAt`); a 12-hour time read from the clock, whose reading turns as the clock passes it
 * (`readTime`); and the last trains, which go as they leave. ONE rule for two questions — does the page's minute redraw the
 * answer (`lookupFollowsClock`), and does a redraw work it out again (the answer's key) — so the two cannot drift. Pure.
 * @param {import('./trains-question.js').Question} ask
 * @param {Date} now  London's clock (`londonNow`)
 * @returns {boolean}
 */
export function followsClock(ask, now) {
    return !!ask.place && (!ask.timeText || ask.cue === 'by' || ask.cue === 'leaveBy' || ask.cue === 'arriveAfter' || !!ask.unclear || ask.clock || ask.last
        || smallHoursNow(now));
}

/** Whether the question in the box moves on with the minute (`followsClock`): the page's minute redraws it then. */
export function lookupFollowsClock() {
    const now = londonNow();
    return followsClock(parseQuestion(/** @type {HTMLInputElement|null} */ (el('trLookupInput'))?.value ?? '', now), now);
}

/**
 * "Or did you mean": a station chip under the answer puts that station in the box, keeping the question typed —
 * its time, and whether it comes back or must get there by then (`questionText`).
 * @param {string} crs
 */
export function chooseJourneyStation(crs) {
    const box = /** @type {HTMLInputElement|null} */ (el('trLookupInput'));
    if (!box || !STATIONS[crs]) return;
    box.value = questionText(STATIONS[crs], parseQuestion(box.value));
}

/**
 * "Leave by 17:15 or arrive by 17:15?": a chip under the answer to a bare "before 17:15" puts that reading of the question
 * in the box (trains-render-journey.js → `renderJourney`, `either`), written by `questionText`, so the box says what it answers.
 * @param {string} question
 */
export function askJourney(question) {
    const box = /** @type {HTMLInputElement|null} */ (el('trLookupInput'));
    if (box && question) box.value = question;
}

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Focus the answer's first line — made focusable for it (`tabindex="-1"`, never a Tab stop) — so a reader is taken to the
 * answer a press produced, not back to the box. Its words are what a screen reader is told of the answer (trains-status.js).
 * @param {FocusOptions} [opts]
 * @returns {boolean} whether there was a line to focus
 */
export function focusAnswer(opts) {
    const first = /** @type {HTMLElement|null} */ (el('trLookupResult')?.firstElementChild ?? null);
    if (!first) return false;
    if (!first.matches('a[href], button, input, summary, [tabindex]')) first.setAttribute('tabindex', '-1');
    first.focus(opts);
    return first === document.activeElement;
}

/**
 * Each "Where it stops" in the answer, keyed by its TRAIN — the date line above it (`.tr-jr-meta`) and the train's own
 * line: its time, where it ends and its route. Never by its place in the list, which moves up as a train leaves.
 * @param {HTMLElement} node
 * @returns {[string, HTMLElement][]}
 */
function stopsByTrain(node) {
    let date = '';
    /** @type {[string, HTMLElement][]} */
    const out = [];
    for (const n of /** @type {HTMLElement[]} */ ([...node.querySelectorAll('.tr-jr-meta, details.tr-jr-stops')])) {
        if (n.matches('.tr-jr-meta')) { date = n.firstElementChild?.textContent ?? ''; continue; }
        const line = [...(n.parentElement?.children ?? [])].find(c => c.matches('.tr-jr-line'));
        out.push([`${date} · ${line?.textContent ?? ''}`, n]);
    }
    return out;
}

/** The attributes that name what a button in the answer does — a station, a station chip, a reading of the question. */
const NAMES = /** @type {const} */ (['station', 'journey', 'ask']);

/**
 * Write the answer (`setHTML`), keeping what its reader had: a "Where it stops" they opened stays open while its train is
 * still listed, and focus on it — or on a button that is still there — stays; focus on anything that has gone goes to the
 * answer's first line, never to the page. Find a train redraws as the minute moves the list on, and without this the
 * second train's stops folded shut as the first one left (Trains audit, 15 Dec 2026), as Next out's rows once did.
 * @param {HTMLElement|null} node @param {string} html
 */
function setAnswer(node, html) {
    if (!node || lastHtml.get(node) === html) return;
    const before = stopsByTrain(node);
    const opened = new Set(before.filter(([, d]) => d.hasAttribute('open')).map(([k]) => k));
    const active = /** @type {HTMLElement|null} */ (document.activeElement);
    const held = active && active !== node && node.contains(active) ? active : null;
    const heldStops = held ? before.find(([, d]) => d.contains(held))?.[0] : undefined;
    const heldName = held && !heldStops ? NAMES.find(k => held.dataset?.[k] !== undefined) : undefined;
    const heldValue = heldName ? held?.dataset[heldName] : undefined;
    setHTML(node, html);
    const after = stopsByTrain(node);
    for (const [k, d] of after) if (opened.has(k)) d.setAttribute('open', '');
    if (!held) return;
    const back = heldStops ? after.find(([k]) => k === heldStops)?.[1].querySelector('summary')
        : heldName ? /** @type {HTMLElement[]} */ ([...node.querySelectorAll('button')]).find(b => b.dataset[heldName] === heldValue) : null;
    if (back) back.focus({ preventScroll: true });
    else focusAnswer({ preventScroll: true });
}

/** Write HTML only when it changed, so an unchanged live region is not announced again. */
const lastHtml = new WeakMap();
/** @param {HTMLElement|null} node @param {string} html */
function setHTML(node, html) {
    if (!node || lastHtml.get(node) === html) return;
    lastHtml.set(node, html);
    node.innerHTML = html;
}

/** @param {string} id @param {string} text */
export function setText(id, text) {
    const node = el(id);
    if (node) node.textContent = text;
}

/** @param {string} id */
export function el(id) { return document.getElementById(id); }

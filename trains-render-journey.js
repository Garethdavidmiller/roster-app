// @ts-check
/**
 * trains-render-journey.js — Find a train's answer, as HTML strings, from trains-journey.js's `journey`.
 *
 * Pure: no DOM, no state, as trains-render.js is; a file of its own because the journey box is a subject of
 * its own — the answer to "Aylesbury, after 17:15" with its deadlines, its Christmas days, leaf fall and the
 * "leave by or arrive by" chips. What the box SAYS lives here: the answer (`renderJourney`), a place it
 * cannot find (`renderNoStation`), a time it cannot read (`timeHint`) and the words those share.
 *
 * It borrows three things from trains-render.js, which never imports this file: the day tabs' names
 * (`DAY_NAMES`), Next out's Christmas line, short (`furtherChangesShort`), and the rule that keeps a station's
 * name whole on a line (`wholeNameHtml`), so each is still written once.
 */

import { trainRoute } from './trains-routes.js';
import { escapeHtml as esc } from './html-utils.js';
import { JOURNEY_PLANNER_URL, dateWords, serviceMinutes, viaWords, railwayToday, inSmallHours, smallHoursNow, clockOf } from './trains-change.js';
import { CHANGE_DATE, FURTHER_CHANGES_UNTIL, DEC_VALID_UNTIL } from './trains-data.js';
import { questionText, parseQuestion, NAMED_DAYS, DATE_TYPED } from './trains-question.js';
import { isoDate, dayWord, christmasTrain } from './trains-journey.js';
import { holidayOf, referenceOf } from './trains-service-day.js';
import { DAY_NAMES, furtherChangesShort, wholeNameHtml } from './trains-render.js';
import { townStations } from './trains-station-search.js';

/** What Find a train says of Christmas Day, when no Chiltern train runs (owner, 28 Nov 2026; `renderJourney`). */
export const NO_TRAINS_CHRISTMAS = 'No Chiltern trains run on Christmas Day.';

/**
 * ── ONE ESCAPED BUILDER (Trains audit, 15 Dec 2026) ── Every sentence the box writes goes through `html`, a tagged template
 * that ESCAPES EVERY VALUE put into it — a station's name, a time, a sentence — unless the value is HTML already made safe
 * (`Safe`: a link, a name kept whole by `wholeNameHtml`, or a part `html` itself wrote). "Next train to Chalfont & Latimer" was
 * the one heading the old rule — `esc()` round each name, by hand — missed; with the builder there is no hand to miss it.
 * Join parts with `cat`, never `+`: `+` turns them back into plain text, which the next `html` would escape again.
 */
class Safe {
    /** @param {string} h  HTML, already safe */
    constructor(h) { this.h = h; }
    /** @returns {string} */
    toString() { return this.h; }
}
/** HTML already safe, put into `html` as it is. @param {string} h */
const safe = (h) => new Safe(h);
/** A value put into `html`: a `Safe` as it is, a list each part so, nothing for '', null, undefined or false, else escaped text.
 *  @param {unknown} v @returns {string} */
const piece = (v) => v instanceof Safe ? v.h : Array.isArray(v) ? v.map(piece).join('') : v === null || v === undefined || v === false ? '' : esc(String(v));
/** The tagged template: the literal HTML as written, every value through `piece`. @param {TemplateStringsArray} strings @param {...unknown} values */
const html = (strings, ...values) => safe(strings.reduce((out, s, i) => out + s + (i < values.length ? piece(values[i]) : ''), ''));
/** Parts joined, each through `piece`. @param {...unknown} parts */
const cat = (...parts) => safe(parts.map(piece).join(''));

/** The journey planner, as a link in a sentence. */
const PLANNER = `<a href="${JOURNEY_PLANNER_URL}" target="_blank" rel="noopener noreferrer">the journey planner</a>`;
/** …as a part `html` puts in as it is. */
const planner = safe(PLANNER);

/** Where Boxing Day's trains are — Christmas Day's answer after its "no trains". */
export const BOXING_DAY_LINE = `<p class="card-explainer tr-lead">For Boxing Day’s trains, check ${PLANNER}.</p>`;

/** Christmas Day's "no trains", alone: Next out's, under a Christmas line that already points to the planner
 *  (trains-next-card.js). */
export const CHRISTMAS_NONE = `<p class="tr-answer"><strong>${NO_TRAINS_CHRISTMAS}</strong></p>`;

/** Christmas Day's whole answer, for a journey or a time alone: no train, and where Boxing Day's are. */
export const CHRISTMAS_ANSWER = CHRISTMAS_NONE + BOXING_DAY_LINE;

/**
 * A date past the books' last day: no train for it, and where to look instead. ONE answer for both ways to ask — a station's
 * question (`renderJourney`, `j.beyond`) and a time alone (trains-cards.js), which listed the ended books' trains under the
 * date asked, "Tuesday 1 June", as if they ran that day (an outside review of v30.19, 20 Dec 2026). A date half a year or
 * more away names its year: "13 Dec" asked on 15 December is next December's (trains-question.js → `takeDates`).
 * @param {Date} d  the date asked @param {Date} now  the page's clock @returns {string} HTML
 */
export function pastBooksAnswer(d, now) {
    return String(html`<p class="tr-answer"><strong>${pastBooksWords(d, now)}</strong> Check ${planner}.</p>`);
}

/** That sentence's words, plain: also under a deadline's answer whose next day is past the books (`renderJourney`).
 *  @param {Date} d @param {Date} now @returns {string} */
function pastBooksWords(d, now) {
    const far = isoDate(d) >= isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 180, 12));
    const on = dateWords(isoDate(d), 0, { weekday: true }) + (far ? ` ${d.getFullYear()}` : '');
    return `The timetables on this page end on ${dateWords(DEC_VALID_UNTIL, 0, { weekday: true })}${far ? ` ${DEC_VALID_UNTIL.slice(0, 4)}` : ''}, so they have no trains for ${on}.`;
}

/**
 * On Boxing Day or a bank holiday the books hold an ordinary day's trains, so the answer says so first; '' on any other
 * date, and on Christmas Day, which has its own answer (`CHRISTMAS_ANSWER`). `day` is the holiday the trains shown stand
 * in for (`referenceOf`, trains-service-day.js) where it is not the railway day's own: the 00:01 filed under Thursday
 * that leaves on Good Friday is "Good Friday's trains are not on this page — these are an ordinary Thursday's".
 * WITHOUT THE PLANNER (`planner: false`) under a line that already points to it — Next out's Christmas line (polish
 * pass 2's review, 19 Dec 2026: "…check the journey planner" twice, back to back, on Boxing Day).
 * @param {Date} date  the railway day the trains are filed under
 * @param {string|null} [day]
 * @param {{ planner?: boolean }} [opts]
 */
export const holidayNote = (date, day = holidayOf(date), { planner: withPlanner = true } = {}) => {
    if (!day || day === 'Christmas Day') return '';
    const named = day.charAt(0).toUpperCase() + day.slice(1);
    return String(html`<p class="card-explainer tr-lead tr-jr-holiday"><strong>${named}’s trains are not on this page — these are an ordinary ${
        date.toLocaleDateString('en-GB', { weekday: 'long' })}’s.</strong>${withPlanner ? html` Check ${planner}.` : ''}</p>`);
};

/** Words that name a day — "tomorrow", "Monday", "sat", "weekend" — for which the day tabs are the way to ask: the words the
 *  box reads (trains-question.js → `NAMED_DAYS`), and the ones it does not — "new year's day" and a date typed ("24 December",
 *  `DATE_TYPED`) among them: each was answered for today with no word of how to ask for another day (4 Dec 2026). */
export const DAY_WORDS = new RegExp(`\\b(?:${[...Object.keys(NAMED_DAYS), 'yesterday', 'weekends?', 'weekdays?', 'christmas', 'boxing',
    'new\\s*years?', 'nye'].join('|')})\\b|${DATE_TYPED.source}`, 'i');

/**
 * What the box says of words it did not read (`unused`): that they are not part of the answer — and, when they name a day
 * (`DAY_WORDS`), how to ask for another day, and that any other date is the journey planner's. A date typed with a time alone
 * ("24/12 17:00") is said with the same words (trains-cards.js).
 * @param {string} unused  as typed
 * @param {boolean} [via]  the answer names each train's route, so "via Amersham" is said to be answered that way
 * @returns {string} HTML, '' for no words
 */
export function unreadNote(unused, via = false) {
    if (!unused) return '';
    // The tabs by their names, quoted, and where they are: "Weekdays answers for today" read as a slip (5 Dec 2026).
    const tabs = [DAY_NAMES.SX, DAY_NAMES.SO, DAY_NAMES.SU].map(n => `“${n}”`);
    // Its first sentence is the news, and all a screen reader is told before the answer (`.tr-unread-what`; trains-status.js →
    // `lookupLine`): the rest is how to ask otherwise, and read out whole it put 75 words before the train (6 Dec 2026).
    return String(cat(html`<p class="card-explainer tr-note tr-unread"><span class="tr-unread-what">This box reads a station and a time, so “${unused}” is not part of this answer.</span>`,
        DAY_WORDS.test(unused) ? html` For another day, type “tomorrow” or the day, such as “Saturday”, or press ${tabs.join(', ').replace(/, (?=[^,]*$)/, ' or ')} under Day, below. ${
            tabs[0]} answers for today, or the next weekday at a weekend; ${tabs[1]} and ${tabs[2]} for the next one. For any other date, check ${planner}.` : '',
        /\bvia\b/i.test(unused) && via ? ' This answer takes trains by either route, and each one says which it takes.' : '',
        safe('</p>')));
}

/**
 * What the box says of a time it cannot read (trains-cards.js → `renderLookup`). A bare hour from 1 to 12 — "Gerrards
 * Cross for 9" — is never guessed at (`parseTypedTime`), but answered with the ways to write it, since "9" could be 09:00 or
 * 21:00. (From 13 to 23 it is that hour, and read: trains-question.js → `parseQuestion`, owner, 15 Dec 2026.) Anything else,
 * the example.
 * A count of minutes or hours ("in 20 minutes", "in 2 hours") is not a clock time, and the ways to write one as a time
 * would point the wrong way ("add the minutes: 20:00"), so it is asked for the clock time instead (Trains audit, 4 Dec 2026).
 * A TIME THE DAY DISAGREES WITH ("Oxford tonight 08:00", trains-question.js → `Question.clash`): said, and asked — "tonight"
 * with a morning time is a chip for each reading, the evening's time tonight or the time typed tomorrow (owner, 15 Dec 2026).
 * @param {string} typed  the time as typed
 * @param {string} [whole]  the whole question, to see a count of minutes or hours, or a day the time disagrees with
 * @returns {string} HTML
 */
export function timeHint(typed, whole = '') {
    // The count is said back with its figures ("20 minutes": trains-question.js → `parseQuestion`), and looked for after them.
    const figures = typed.trim().replace(/\s*(?:min|mins|minutes?|hours?|hrs?)$/i, '');
    const count = new RegExp(`\\b(?:in\\s+)?${figures.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(?:min(?:ute)?s?|hours?|hrs?)\\b`, 'i').exec(whole);
    if (count) return String(html`<p class="card-explainer tr-lead">“${count[0]}” is a wait, not a time this box reads — type the clock time you mean, such as 17:15.</p>`);
    const q = whole ? parseQuestion(whole) : null;
    if (q?.clash) {
        // The time as read on the 24-hour clock, and the part of the day it is in.
        const read = parseQuestion(whole.replace(new RegExp(`\\b${q.clash}\\b`, 'i'), ' ')).time ?? '';
        const h = Number(read.slice(0, 2));
        const evening = `${String(h % 12 + 12).padStart(2, '0')}${read.slice(2)}`;
        const ask = (/** @type {string} */ text, /** @type {string} */ label) => html`<button type="button" class="tr-pick" data-ask="${text}">${label}</button>`;
        // "Tonight" itself: a chip for its evening (a morning time turned) and for the time tomorrow, or today in the afternoon.
        const morning = `${String(h % 12).padStart(2, '0')}${read.slice(2)}`;
        const chips = /^to(?:night|nite)$/i.test(q.clash) && read
            ? [h < 12 ? ask(whole.replace(q.timeText, evening), `${evening} tonight`) : '',
                ask(whole.replace(new RegExp(`\\b${q.clash}\\b`, 'i'), h < 12 ? 'tomorrow' : 'today'), `${read} ${h < 12 ? 'tomorrow' : 'today'}`)].filter(Boolean)
            : [];
        // Any other part of the day ("08:00 in the evening"): the time it would be in that part, to type.
        const meant = q.half === 'am' ? morning : evening;
        return String(cat(html`<p class="card-explainer tr-lead">“${q.clash}” and “${typed.trim()}” do not agree: ${read} is in the ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}.`,
            chips.length ? '' : html` Type the time you mean on the 24-hour clock, such as ${meant}, or the day.`, safe('</p>'),
            chips.length ? html`<div class="tr-picks tr-jr-ways"><p class="tr-picks-label">${chips.length > 1 ? 'Which did you mean?' : 'Did you mean'}</p>${chips}</div>` : ''));
    }
    const h = /^\d{1,2}$/.test(typed.trim()) ? Number(typed) : -1;
    const ways = h >= 1 && h <= 12 ? `add the minutes or am/pm: ${String(h).padStart(2, '0')}:00, ${h}am or ${h}pm` : '';
    return String(html`<p class="card-explainer tr-lead">${ways ? `“${typed.trim()}” is not a time this box reads — ${ways}.` : 'Type a time like 17:15, 1715 or 5.15pm.'}</p>`);
}

/** What the journey box says of Marylebone itself (`renderNoStation`): it answers trains coming back too. */
export const MARYLEBONE_HINT = 'Every train on this page starts or ends at London Marylebone. Type the other station: '
    + '“Aylesbury, after 17:15” for a train there, or “from Aylesbury, after 17:15” for one coming back.';
/** What the journey box says when it cannot read what was typed: how to ask, in the box's own example. */
export const JOURNEY_HINT = 'Type a station, a time like 17:15, 1715 or 5.15pm, or both: Aylesbury, after 17:15.';
/** That hint as the box's whole answer, for words that name neither a station nor a time ("last train", "tomorrow"). @returns {string} HTML */
export const journeyHint = () => String(html`<p class="card-explainer tr-lead">${JOURNEY_HINT}</p>`);

/**
 * "Aylesbury, after 17:15" answered (trains-journey.js → `journey`): the first train from Marylebone that
 * stops there, in a box of its own, then the next two — each with when it leaves, where it ends, its route
 * where the data tells two apart, when it gets there, and where it stops on tap.
 *
 * THE PLAN, NOT THE BOARDS. Above the answer: the date it is for and the timetable it comes from, by name
 * ("Timetable from Sunday 13 December"), and the word "Scheduled", because the time is the published one and
 * a colleague must not take it for live running. A later train that gets there first says so — Aylesbury's
 * two routes take different times, and "before the 17:53" is the thing to tell the customer.
 *
 * NO TRAIN LEFT. Said, with the first train the next day from the next day's own timetable; with none then
 * either, the journey planner, which finds a route with a change of train. "Today", "tomorrow" and "tonight"
 * are the CALENDAR's (`dayWord`): at 00:30 on a Tuesday, its 06:35 is "First train today", not "tomorrow".
 *
 * CHRISTMAS IS NOT HERE. A date in the weeks Chiltern is still changing (`timetable.festive`, the window of
 * the overview's `#trFestive` line) carries that line too, or "Scheduled" reads as the time to tell a
 * customer for Christmas Eve. On 25 and 26 December (`holidayOf`) the books hold an ordinary Friday's trains,
 * so a boxed "Scheduled" 08:27 is a train that does not run: NO CHILTERN TRAIN RUNS ON CHRISTMAS DAY (owner,
 * 28 Nov 2026), so that day answers with that sentence and no train, and a late question on Christmas Eve
 * says it of the next day too. Boxing Day's answer drops "Scheduled" and leads with what the trains are — an
 * ordinary day's — and the planner, which has the day's own.
 *
 * WORDS IT DID NOT READ ("Aylesbury tomorrow", `unused`) are said first, so the answer is not taken for them
 * — with how to ask for another day only when they name one (`DAY_WORDS`), and, for "via Amersham", what the
 * answer does with a route.
 *
 * THE QUESTION AS ASKED, OR NONE: "by 17:15" (`j.by`) is the last train that arrives by then, "leaving by
 * 17:15" (`j.leaveBy`) the last that leaves by then, "from Aylesbury" (`j.dir === 'in'`) a train coming back;
 * where the books cannot answer (`j.missing`) or have ended (`j.beyond`), it says so, with the planner —
 * never another question's train. A time no word explains (`guessed`) opens the answer with how it was taken,
 * and how to ask the other ways; a bare "before 17:15" (`either`), answered as arriving by, with both
 * readings as chips that ask again (`data-ask`), as "Or did you mean" does. Leaf fall is said.
 *
 * A deadline today offers only trains still to leave (`j.leaving`), else the next to leave; one gone today is
 * for tomorrow (`passed`), said first.
 *
 * WHAT IT READ, WHERE IT CHOSE (`readAs`, `dayAsked`; owner, 30 Nov 2026): a 12-hour time read as the next to
 * come, a time said in words and a day named are each said first — "“5.15” is read as 17:15. For 05:15, type
 * “05:15”." — so a wrong reading shows, with how to ask the other. "Last train to Aylesbury" (`j.last`) is
 * the day's last, then the ones before.
 * @param {ReturnType<typeof import('./trains-journey.js').journey>} j
 * @param {{ crs: string, stations: Readonly<Record<string, string>>, asked: 'time'|'now'|'day', now: Date, others?: string[], unused?: string,
 *   guessed?: boolean, passed?: boolean, either?: boolean, readAs?: string, dayAsked?: string, dayTyped?: string, askedOn?: Date|null, gone?: string,
 *   halfTyped?: string, firstLeft?: string }} o
 *   asked — a time was typed; no time, today, so from now; or no time on another day, so from its first train ·
 *   now — the clock, whose calendar date "today" means · others — the search's other matches, to choose instead ·
 *   unused — words typed after the station that the box does not read · guessed — no word said what the time
 *   typed is · passed — a deadline gone today · either — a bare "before", "until" or "till" · readAs — a time whose
 *   reading the answer says, as typed · dayAsked — the words of a day the question named, whose date this answer is for ·
 *   dayTyped — the day's words as typed, "today" included, which a chip that asks again keeps (external review, 2 Dec 2026:
 *   "Leave by 17:00" dropped "today", and the day tab chose the date) · askedOn — the calendar date the day named, when the
 *   answer is for the railway day before it (a time after midnight: trains-journey.js → `railwayDateAsked`) · gone — a
 *   small-hours time to leave at that has passed tonight, so the answer is from now (trains-cards.js), as typed ·
 *   halfTyped — the part of the day said ("night"), which a chip that asks again keeps, as it keeps the day ·
 *   firstLeft — "first train" asked today, when the day's first has left: its time, said first, and the answer is from now
 * @returns {string}
 */
export function renderJourney(j, { crs, stations, asked, now, others = [], unused = '', guessed = false, passed = false, either = false, readAs = '', dayAsked = '',
    dayTyped = dayAsked, askedOn = null, gone = '', halfTyped = '', firstLeft = '' }) {
    const name = stations[crs] ?? crs;
    const deadline = j.by || j.leaveBy;
    const lastFirst = deadline || j.last;   // the trains listed last first, then the ones before
    const london = stations.MYB ?? 'London Marylebone', out = j.dir !== 'in';
    const dest = out ? name : london;   // where the passenger is going
    // A date half a year or more away names its year: "13 Dec" asked on 15 December is next December's, past the books, and
    // "no trains for Monday 13 December" read as two days ago (a date typed: trains-question.js → `takeDates`; 15 Dec 2026).
    const far = (/** @type {Date} */ d) => isoDate(d) >= isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 180, 12));
    const on = (/** @type {Date} */ d) => dateWords(isoDate(d), 0, { weekday: true }) + (far(d) ? ` ${d.getFullYear()}` : '');
    /** A station's name kept whole on its line (`wholeNameHtml`). @param {string} n */
    const whole = (n) => safe(wholeNameHtml(n));
    // A holiday: no "Scheduled", and what the trains are, first (the header). WHICH holiday is the shared decision about
    // the trains this answer shows (`referenceOf`, trains-service-day.js) — the day they are filed under, or the day one
    // of them leaves on: the 00:01 asked for at midnight on Good Friday is Thursday's, and was given as "Scheduled" with
    // no word of Good Friday while Next out called it a reference time (an outside review of v29.65, 17 Dec 2026).
    // The asked day's trains are all of them (`j.trains`); a next day shows only its first.
    /** @param {import('./trains-journey.js').JourneyDay} day @returns {string|null} */
    const refOf = (day) => holidayOf(day.date)
        ?? (day === j ? j.trains : day.trains.slice(0, 1)).map(t => referenceOf(day.date, t.dep)).find(Boolean) ?? null;
    const meta = (/** @type {import('./trains-journey.js').JourneyDay} */ day) => cat(html`<p class="tr-jr-meta"><span>${on(day.date)}</span>`,
        html`<span>${day.timetable.label}</span>${refOf(day) ? '' : safe('<span class="tr-jr-sched">Scheduled</span>')}</p>${safe(holidayNote(day.date, refOf(day)))}`);
    /** One train: its time and end, its route, when it gets there, and its stops on tap. */
    const train = (/** @type {import('./trains-journey.js').Departure} */ t, /** @type {boolean} */ via,
        /** @type {import('./trains-journey.js').Departure|null} */ first) => {
        const to = stations[t.to] ?? t.to;
        const dep = t.dep ?? '';
        const route = via && t.via ? html`<span class="tr-jr-via">, ${viaWords(t.via)}</span>` : '';
        // A later train that gets there sooner, said with the train it beats (the header); never of a deadline's earlier trains.
        const sooner = !lastFirst && first?.arrives && t.arrives && serviceMinutes(t.arrives) < serviceMinutes(first.arrives) ? `, before the ${first.dep}` : '';
        // Each place kept whole on its line (`wholeNameHtml`): "Gets to Stratford-upon- / Avon" broke the name, not the sentence.
        const gets = j.by || j.arriveAfter ? html`Arrives at ${whole(dest)}` : !out ? html`Gets to ${whole(london)}`
            : t.to === crs ? 'Gets there' : html`Gets to ${whole(name)}`;
        const arr = t.arrives ? html`<p class="tr-jr-arr">${gets} at ${t.arrives}${sooner}</p>` : '';
        const stop = (/** @type {string} */ time, /** @type {string} */ at) => at === crs
            ? html`<li class="tr-jr-here"><span class="tr-near-time">${time}</span> <strong>${stations[at] ?? at}</strong><span class="sr-only">, the station asked about</span></li>`
            : html`<li><span class="tr-near-time">${time}</span> ${stations[at] ?? at}</li>`;
        // "Where they stop" asked of one train, as a list with each stop's time — coming back, from its start to Marylebone.
        const list = out ? [stop(dep, 'MYB'), ...t.stops.map(s => stop(s.time, s.crs))]
            : [...t.stops.map(s => stop(s.time, s.crs)), stop(t.arrives ?? '', 'MYB')];
        const stops = t.stops.length
            ? html`<details class="tr-jr-stops"><summary>Where it stops<span class="sr-only">, the ${dep}</span></summary><ol class="tr-jr-stoplist">${list}</ol></details>`
            : '';
        const line = out ? html` to ${whole(to)}` : html` from ${whole(name)} to ${whole(london)}`;
        return html`<p class="tr-jr-line" data-route="${trainRoute(out ? t.to : t.from, t.via)}"><span class="tr-jr-time">${dep}</span>${line}${route}</p>${arr}${stops}`;
    };
    const first = (/** @type {import('./trains-journey.js').JourneyDay} */ day) =>
        html`<div class="tr-answer tr-jr-first" data-route="${trainRoute(out ? day.trains[0].to : day.trains[0].from, day.trains[0].via)}">${train(day.trains[0], day.via, null)}</div>`;
    // The station's own card, a press away — what "Jump to a station" did, for the station asked about.
    const card = cat(html`<button type="button" class="tr-head tr-head--plain tr-jr-card" data-station="${crs}"><span class="tr-head-text">`,
        html`<span class="tr-head-lead">All trains to and from ${whole(name)}</span></span><span class="tr-head-go" aria-hidden="true">›</span></button>`);
    const choose = others.length ? stationChips('Or did you mean', others, stations) : '';
    const sched = (/** @type {import('./trains-journey.js').JourneyDay} */ day) => refOf(day) ? ''
        : html`<p class="card-explainer tr-note">Scheduled means Chiltern’s published time, not live running: on the day a train can still be late or cancelled.</p>`;
    // Next out's own Christmas line, short (`furtherChangesShort`), under the date it is about — said once. KEPT IN THE
    // ANSWER (polish pass 2, 19 Dec 2026, measured on the screenshots): with an answer on screen, Next out's line is a
    // screen above it on a phone and on a 1366 laptop alike, and "Find a train" at the top jumps past it — and this is
    // the time a colleague tells a customer. Not where a holiday's own line already sends the reader to the planner
    // (`holidayNote`, from `meta`): Boxing Day said "check the journey planner" twice, back to back. Worded for TODAY, as
    // Next out's is ("From 13 December to 10 January" asked before the change, "Until 10 January" from it).
    const festive = (/** @type {import('./trains-journey.js').JourneyDay|null} */ day) => day?.timetable.festive && !refOf(day)
        ? html`<p class="card-explainer tr-note tr-festive">${safe(furtherChangesShort(CHANGE_DATE, FURTHER_CHANGES_UNTIL, isoDate(railwayToday(now)) >= CHANGE_DATE))}</p>` : '';
    // The day sentences only for words that name a day; the route sentence only where the answer names each train's
    // route (`via`) — of Gerrards Cross no train here says one.
    const shownVia = j.trains.length ? j.via : !!j.next?.via;
    const unread = safe(unreadNote(unused, shownVia));
    // A time after midnight on today's railway day is tonight's, never "today after 02:30" (the Trains page check, 2 Dec 2026).
    const small = asked === 'time' && !!j.at && inSmallHours(j.at);
    // Only of the night still running: the night after it is named by its date (`railwayToday`).
    const tonight = isoDate(j.date) === isoDate(railwayToday(now));
    const dayText = (small ? (tonight ? 'tonight' : null) : dayWord(j.date, now)) ?? `on ${on(j.date)}`;
    // How the answer took a time no word explained (the header): the first sentence is what a screen reader is told
    // (trains-status.js → `lookupLine`); the second, how to ask the other ways.
    const at = j.at ?? '';
    const took = out ? `from ${london} to ${name}, leaving at ${at} or later` : `from ${name} to ${london}, leaving ${name} at ${at} or later`;
    const other = out ? `If the customer means arriving by ${at}, type “${name}, arriving by ${at}”. For a train coming back, type “from ${name}, after ${at}”.`
        : `If the customer means arriving at ${london} by ${at}, type “from ${name}, arriving by ${at}”.`;
    // In the small hours a deadline gone is tonight's, and the answer is the night after's: named by its date.
    const night = smallHoursNow(now);
    // How to ask for the next train from now, as a station chip would write it.
    const fromNow = `For the next train from now, type “${out ? name : `from ${name}`}”.`;
    const [what, how] = firstLeft ? [`The first train ${out ? `to ${name}` : `from ${name} to ${london}`}${smallHoursNow(now) ? '' : ' today'}, the ${firstLeft}, has left.`, '']
        : gone ? [`${gone} has passed tonight, so this answer is from now.`, '']
        : passed && at ? [`${at} has passed ${night ? 'tonight' : 'today'}, so this answer is for ${night ? on(j.date) : dayWord(j.date, now) ?? on(j.date)}.`, fromNow]
        : guessed && asked === 'time' && at ? [`Answering for trains ${took}.`, other] : ['', ''];
    const reading = what ? html`<p class="card-explainer tr-note tr-reading"><span class="tr-reading-what">${what}</span> ${how}</p>` : '';
    // A TIME TO LEAVE AT, ALREADY GONE TODAY (owner, 15 Dec 2026): "Oxford 10:00" asked at 14:00 is answered with today's 10:06
    // and 10:40 — it can be a question about the timetable — but said to have left, with how to ask for the next from now.
    const nowMinutes = serviceMinutes(clockOf(now));
    const leftCount = asked === 'time' && !deadline && !j.arriveAfter && !gone && tonight
        ? j.trains.filter(t => t.dep && serviceMinutes(t.dep) < nowMinutes).length : 0;
    // Its own class, not `.tr-reading`: a question can have both lines, and each is found by its own.
    const left = leftCount ? html`<p class="card-explainer tr-note tr-jr-left"><span class="tr-reading-what">${leftCount === j.trains.length
        ? 'These trains' : 'Some of these trains'} left earlier ${night ? 'tonight' : 'today'}.</span> ${fromNow}</p>` : '';
    // A day named, and a time the box chose how to read (the header): said first, with how to ask for the other time.
    // Of the time TYPED: answered from now (`gone`), the answer's own time is the clock's, not what was read.
    const read = gone || at;
    // Twelve o'clock's other half is typed "12:30pm": "12:30" alone is read as the half it was read as already.
    const otherHalf = !read ? '' : `${String((Number(read.slice(0, 2)) + 12) % 24).padStart(2, '0')}${read.slice(2)}`;
    // With "tonight" typed, the other half is another day's, said with it: "Aylesbury 09:15 tonight" would be a time the day
    // disagrees with (trains-question.js → `Question.clash`), and asked about again.
    const tonightTyped = /\bto(?:night|nite)\b/i.test(dayTyped);
    const typeIt = (read.startsWith('00') ? `12${read.slice(2)}pm` : otherHalf)
        + (tonightTyped ? (Number(otherHalf.slice(0, 2)) < 12 ? ' tomorrow' : ' today') : '');
    const when = isoDate(j.date) === isoDate(now) ? '' : ` ${dayWord(j.date, now) ?? `on ${on(j.date)}`}`;
    const evening = askedOn && isoDate(askedOn) !== isoDate(j.date) ? ` After midnight, trains run in the timetable of the evening before, ${on(j.date)}.` : '';
    const readDay = dayAsked ? `“${dayAsked}” is read as ${on(askedOn ?? j.date)}.${evening}` : '';
    const readTime = readAs && read ? `“${readAs}” is read as ${read}${dayAsked ? '' : when}.` : '';
    // A bare hour from 13 to 23 ("Oxford 21") has no other half to offer: it can only be that hour.
    const otherWay = readTime && !(/^\d{1,2}$/.test(readAs.trim()) && Number(readAs) >= 13);
    const readas = readDay || readTime ? cat(html`<p class="card-explainer tr-note tr-readas"><span class="tr-reading-what">${[readDay, readTime].filter(Boolean).join(' ')}</span>`,
        html`${otherWay ? ` For ${otherHalf}, type “${typeIt}”.` : ''}</p>`) : '';
    // A bare "before 17:15" (the header): what it was taken to mean, then both readings, each a chip that asks again.
    const way = (/** @type {'leaveBy'|'by'} */ cue, /** @type {string} */ label) => html`<button type="button" class="tr-pick" data-ask="${questionText(name, { dir: j.dir, cue, timeText: at, dayText: dayTyped, halfText: halfTyped })}">${`${label} by ${at}`}</button>`;
    const ways = either && j.by && at ? cat(html`<p class="card-explainer tr-note tr-reading"><span class="tr-reading-what">${`Answering for trains arriving at ${dest} by ${at}.`}</span></p>`,
        html`<div class="tr-picks tr-jr-ways"><p class="tr-picks-label">${`Leave by ${at} or arrive by ${at}?`}</p>${way('leaveBy', 'Leave')}${way('by', 'Arrive')}</div>`) : '';
    // Past the books' last day: no train, and where to look instead (`beyond`; trains-journey.js → `journey`).
    if (j.beyond) return String(html`${unread}${readas}${safe(pastBooksAnswer(j.date, now))}${card}${choose}`);
    // Christmas Day: no train runs, so none is offered (the header). Asked by the rule a time alone is (`christmasTrain`;
    // trains-cards.js → `renderLookup`): Christmas Day's railway day, or a time typed to leave at that falls on Christmas Day —
    // after midnight on Christmas Eve's railway day. "Aylesbury Friday 00:05" asked on 23 December said "No more trains to
    // Aylesbury on Thursday 24 December leaving after 00:05", as if Thursday had none, where "Friday 00:05" gave this answer
    // (5 Dec 2026). A deadline, or a time to arrive after, can still be met before midnight, so only a time to leave at counts.
    // The date line is Christmas Day's own: Christmas Eve's would read "Thursday 24 December · Scheduled" above "No Chiltern trains run".
    const leaveAt = asked === 'time' && !deadline && !j.arriveAfter ? j.at : null;
    if (christmasTrain(j.date, leaveAt)) return String(html`${unread}${readas}${holidayOf(j.date) ? meta(j) : ''}${safe(CHRISTMAS_ANSWER)}${card}${choose}`);
    // The books cannot answer this question: said, with where to look — never another question's trains (the header).
    if (j.missing) {
        const cannot = j.missing === 'direction' ? `This page cannot answer trains ${out ? `to ${name}` : `from ${name} to ${london}`}: `
                + `its timetable for ${on(j.date)} has ${out ? 'no trains' : `only trains leaving ${london}`}.`
            : j.by || j.arriveAfter ? `This page does not have the time every train gets to ${dest}, so it cannot say which one arrives ${j.by ? 'by' : 'after'} ${at}.`
            : `This page does not have the time every train leaves ${name} for ${london}, so it cannot say which one to catch.`;
        return String(html`${unread}${readas}${meta(j)}<p class="tr-answer"><strong>${cannot}</strong> Check ${planner}.</p>${card}${choose}`);
    }
    const toWhere = out ? `to ${name}` : `from ${name} to ${london}`;
    // Coming back on the Amersham line before leaf fall ends: a train may leave earlier than these times (the header).
    const leaf = (/** @type {import('./trains-journey.js').JourneyDay} */ day) => day.leafFall
        ? cat(html`<p class="card-explainer tr-note tr-jr-leaf">Until ${dateWords(day.leafFall.until, 0, { weekday: true })}, trains via Amersham towards London can leave up to ${day.leafFall.minutes} min `,
            html`earlier than these times: Chiltern’s autumn changes for leaves on the line are not in this timetable. To be safe, be on the platform ${day.leafFall.minutes} min early.</p>`) : '';
    // A train listed last-first that leaves after midnight runs on the calendar day after its railway day: "Last train today …
    // 00:10", asked at 00:30, read as a train gone twenty minutes before (Trains audit, 4 Dec 2026) — and so did "Tuesday 15
    // December · Last train to Aylesbury · 00:10" asked at 14:00, under the main heading (Trains audit, 15 Dec 2026). So it
    // says which morning, wherever the train listed first is the last.
    const afterMidnight = (/** @type {import('./trains-journey.js').JourneyDay} */ day, /** @type {boolean} */ lastOne) => lastOne && day.trains[0]?.dep && inSmallHours(day.trains[0].dep)
        ? `: it leaves after midnight, early on ${dateWords(isoDate(day.date), 1, { weekday: true })}` : '';
    if (j.trains.length) {
        const ask = (j.by ? `Last train ${toWhere} arriving by ${at}` : j.leaveBy ? `Last train ${toWhere} leaving by ${at}`
            : j.arriveAfter ? `${j.last ? 'Last' : 'First'} train ${toWhere} arriving after ${at}`
            // Every heading says whether its time is when the train LEAVES or ARRIVES (external review, 3 Dec 2026: "after
            // 17:15" read as either, and "arriving after" was answered by when it left).
            : j.last ? `Last train ${toWhere}${asked === 'time' ? ` leaving after ${at}` : ''}`
            : asked === 'time' ? `First train ${toWhere} leaving after ${at}` : asked === 'now' ? `Next train ${toWhere}` : `First train ${toWhere}`)
            + afterMidnight(j, lastFirst);
        const then = j.trains.slice(1);
        return String(cat(html`${unread}${readas}${reading}${left}${ways}${meta(j)}${festive(j)}<p class="tr-jr-ask">${ask}</p>${first(j)}`,
            then.length ? html`<p class="tr-picks-label tr-jr-then">${lastFirst ? 'Earlier trains' : 'Then'}</p><ol class="tr-jr-list">${then.map(t => html`<li>${train(t, j.via, j.trains[0])}</li>`)}</ol>` : '',
            html`${leaf(j)}${sched(j)}${card}${choose}`));
    }
    // Nothing left that day, or nothing there by the time. "After 17:15" only when typed: a time read from the clock would
    // change the sentence each minute, and the polite live region would read it out each time.
    const none = !j.total ? (out ? `No train from Marylebone stops at ${name} ${dayText}.` : `No train leaves ${name} for ${london} ${dayText}.`)
        : j.by ? (j.leaving ? `No train ${toWhere} still to leave ${dayText} arrives by ${at}.` : `No train ${toWhere} arrives by ${at} ${dayText}.`)
        : j.leaveBy ? (j.leaving ? `No more trains ${toWhere} leave by ${at} ${dayText}.` : `No train ${toWhere} leaves by ${at} ${dayText}.`)
        : j.arriveAfter ? `No more trains ${toWhere} arrive after ${at} ${dayText}.`
        : `No more trains ${toWhere} ${dayText}${asked === 'time' ? ` leaving after ${at}` : ''}.`;
    // "That day" only of the same date: a deadline's next can be the day after, when that day has no trains at all.
    const nextWord = (j.next && dayWord(j.next.date, now)) ?? (j.next && isoDate(j.next.date) === isoDate(j.date) ? 'that day' : 'the day after');
    // A deadline's next is the same day's first train, which gets there later: the date is already above it.
    const nextMeta = (/** @type {import('./trains-journey.js').JourneyDay} */ day) => isoDate(day.date) === isoDate(j.date) ? '' : html`${meta(day)}${j.timetable.festive ? '' : festive(day)}`;
    const next = j.next?.beyond
        ? html`<p class="card-explainer tr-lead">${pastBooksWords(j.next.date, now)} Check ${planner}.</p>`
        : j.next && holidayOf(j.next.date) === 'Christmas Day'
        ? html`<p class="card-explainer tr-lead">${NO_TRAINS_CHRISTMAS} For Boxing Day’s trains, check ${planner}.</p>`
        : j.next?.trains.length
        ? html`<p class="tr-jr-ask">${j.leaving && isoDate(j.next.date) === isoDate(j.date) ? `Next train ${toWhere}` : `${j.last ? 'Last' : 'First'} train ${nextWord}${afterMidnight(j.next, j.last)}`}</p>${nextMeta(j.next)}${first(j.next)}${leaf(j.next)}${sched(j.next)}`
        : html`<p class="card-explainer tr-lead">None ${nextWord} either. For a journey with a change of train, check ${planner}.</p>`;
    return String(html`${unread}${readas}${reading}${ways}${meta(j)}${festive(j)}<p class="tr-answer"><strong>${none}</strong></p>${next}${card}${choose}`);
}

/**
 * The journey box's answer to an UNCLEAR question (trains-question.js → `Question.unclear`): two readings that give different
 * trains, so no train is offered — the box ASKS which, each reading a chip that puts it in the box (owner, 4 Dec 2026:
 * an unclear question is never answered with a guess). The chips are the two readings written back (`questionText`), so
 * the box then says plainly what it answers.
 * @param {{ unclear: 'firstOrBy'|'leaveOrArrive'|'leaveOrBy', crs: string, stations: Readonly<Record<string, string>>, dir: 'out'|'in',
 *   at: string, leaveBy?: boolean, either?: boolean, date?: Date|null, others?: string[], asks: [string, string], unused?: string }} o
 *   asks — the two readings, as questions · either — a bare "before", whose reading stays bare · date — the day compared,
 *   when not today · others — the other stations the name could be ("Or did you mean")
 * @returns {string}
 */
export function renderChoice({ unclear, crs, stations, dir, at, leaveBy = false, either = false, date = null, others = [], asks, unused = '' }) {
    const name = stations[crs] ?? crs;
    const london = stations.MYB ?? 'London Marylebone', out = dir !== 'in';
    const from = out ? london : name, to = out ? name : london;
    // Another day than today is said: asked at noon, "by 9am" is tomorrow's (review, 4 Dec 2026).
    const on = date ? `For ${dateWords(isoDate(date), 0, { weekday: true })}, this` : 'This';
    const [lead, labels] = unclear === 'firstOrBy'
        ? [`${on} could mean the day’s first train ${out ? `to ${name}` : `from ${name}`}, or the last one that ${either ? 'is there before' : leaveBy ? `leaves ${from} by` : out ? 'gets there by' : `gets to ${to} by`} ${at}. They are different trains.`,
            ['The day’s first train', `${either ? 'Before' : leaveBy ? 'Leaving by' : 'Arriving by'} ${at}`]]
        : unclear === 'leaveOrBy'
        ? [`${on} could mean trains leaving ${from} from ${at}, or the last one that gets to ${to} by ${at}. They are different trains.`,
            [`Leaving from ${at}`, `Arriving by ${at}`]]
        : [`${on} could mean trains leaving ${from} from ${at}, or trains getting to ${to} from ${at}. They are different trains.`,
            [`Leaving from ${at}`, `Arriving from ${at}`]];
    return String(cat(html`<p class="card-explainer tr-lead">${lead}</p>`,
        html`<div class="tr-picks tr-jr-ways"><p class="tr-picks-label">Which did you mean?</p>${asks.map((ask, i) =>
            html`<button type="button" class="tr-pick" data-ask="${ask}">${labels[i]}</button>`)}</div>`,
        // Another station the name could be, as the answer offers (review, 4 Dec 2026: "get to Ruislip from 5pm" chose West
        // Ruislip with South Ruislip never offered).
        others.length ? stationChips('Or did you mean', others, stations) : '',
        safe(unreadNote(unused))));
}

/** A row of station chips under a label, each putting its station in the box (`data-journey`).
 *  @param {string} label @param {readonly string[]} codes @param {Readonly<Record<string, string>>} stations */
const stationChips = (label, codes, stations) => html`<div class="tr-picks tr-jr-others"><p class="tr-picks-label">${label}</p>${codes.map(c =>
    html`<button type="button" class="tr-pick" data-journey="${c}">${stations[c] ?? c}</button>`)}</div>`;

/**
 * The journey box's answer for a town with more than one station (trains-question.js → `findStation`, `which`): no train,
 * but each station as a chip that puts it in the box with the question kept — never one chosen for the colleague
 * (owner, 1 December 2026). Words after the town that the box does not read are said, as a station's are.
 * @param {string} place  as typed
 * @param {string[]} which  the town's stations
 * @param {Readonly<Record<string, string>>} stations
 * @param {string} [unused]  the words the box did not read, before or after the town's name
 * @param {string} [town]  the town's name as typed (trains-question.js → `findStation`). The words not read can come BEFORE
 *   it, or not be in `place` at all: counted off the end of `place`, "direct train to bicester" said "Bicester North has
 *   two stations" (6 Dec 2026).
 * @returns {string}
 */
export function renderWhichStation(place, which, stations, unused = '', town = unused ? place.slice(0, place.length - unused.length) : place) {
    // The town as its stations print it ("bham" is Birmingham), from as many words as were typed for it.
    const typed = town.trim().split(/[\s-]+/).length;
    const printed = (stations[which[0]] ?? '').split(/[\s-]+/);
    const named = printed.slice(0, typed).join(' ');
    const count = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight'][which.length - 2] ?? String(which.length);
    // A word LATER in the names (trains-question.js → `laterWord`; owner, 15 Dec 2026): "Ruislip" opens neither South nor West
    // Ruislip, so "South has two stations" would be wrong — the word is said as the names print it ("Parkway", "Hill").
    // A town's name opens its stations' names (`townStations`, "bham" by its short form too); a later word does not.
    const word = town.trim().toLowerCase();
    const later = typed === 1 && !townStations(stations, town).length ? printed.find(p => p.toLowerCase().startsWith(word))
        ?? (stations[which[1]] ?? '').split(/[\s-]+/).find(p => p.toLowerCase().startsWith(word)) ?? town.trim() : '';
    const say = later ? `${count.charAt(0).toUpperCase()}${count.slice(1)} stations have “${later}” in their name. Which one?` : `${named} has ${count} stations. Which one?`;
    return String(cat(html`<p class="card-explainer tr-lead">${say}</p>`, stationChips('Choose the station', which, stations), safe(unreadNote(unused))));
}

/**
 * The journey box's answer for a place it cannot find: said, with the closest stations the search knows
 * (trains-question.js → `findStation`) to choose from, and how to ask.
 * @param {string} place  as typed
 * @param {string[]} closest
 * @param {Readonly<Record<string, string>>} stations
 * @returns {string}
 */
export function renderNoStation(place, closest, stations) {
    // Marylebone is where every train here starts or ends, not a station to look up: said so, with both ways to ask.
    if (/marylebone|^myb$|^london$/i.test(place.trim())) return String(html`<p class="card-explainer tr-lead">${MARYLEBONE_HINT}</p>`);
    return String(cat(html`<p class="card-explainer tr-lead">No station matches “${place}”.</p>`,
        closest.length ? stationChips('Closest matches', closest, stations) : '',
        html`<p class="card-explainer tr-note">${JOURNEY_HINT}</p>`));
}

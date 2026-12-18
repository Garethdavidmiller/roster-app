// @ts-check
/**
 * calendar-team-onwith.js — Team Week View's "On with" card: the colleagues whose duties overlap one member's
 * shift on one date, by role, above the week grid (owner, 27 Nov 2026: "Who's on with me?"). Opened from the
 * day panel's "Who’s on with me" through `showWhoIsOn` (calendar-team-view.js).
 *
 * Owns: who counts as a colleague for the card, the card's words and markup, which months it reads, and which
 * dates it answers for.
 * Does NOT own: the overlap arithmetic or its order (team-overlap.js, pure and unit-tested), which shift
 * anybody is on (Team View's `effectiveDay`, handed in — the grid cells' own resolution, so card and grid
 * cannot disagree), how a shift LOOKS (Team View's own cell, `cellDisplay`, handed in: tint, emoji and
 * words), fetching (Team View's SHARED month fetch, never one of its own: CALENDAR_DATA.md 6), or when the
 * card is shown (Team View's state).
 *
 * THE REDESIGN (owner, 28 Nov 2026: "very ugly and clunky. It also needs to be by role. I do not need to see
 * who I am on in the past with either"). Three rules came of it, each easy to undo:
 *   · BY ROLE — one section per Team View grade tab (CEA, CES, Dispatcher), the member's own role first and
 *     the rest in the tabs' order (`rolesInOrder`), organised as the grid beneath it is — never one mixed
 *     list with a grade tag on some rows.
 *   · TODAY TO THREE WEEKS AHEAD (`onWithOffered`) — no button on a past day, nor after the Saturday that
 *     ends the week three weeks on (a roster that far out is not yet the one people work), except Boxing
 *     Day, always offered; a date outside that reached another way (a panel open over midnight) draws none.
 *   · ONE LINE A COLLEAGUE — the name, their shift as the grid cell draws it, and the stretch together said
 *     quietly (`togetherWords`), in three tracks of fixed width (index.css) so every row lines up and none
 *     wraps at 320px. Colleagues whose times share no minute are NOT listed: the grid beneath shows them,
 *     and a second list of them was most of the clutter.
 *
 * THREE DAYS, NOT ONE. The day before is read for a colleague's overnight still on in the morning, and the
 * day after for the early a member's own overnight meets. A Sunday's day before is last week, and on the 1st
 * last month — outside the week — so the card says which months it reads (`months`, `dates`), and is WITHHELD
 * like the grid while any of them is still being checked or could not be (`decideDisplay`): a half-read card
 * would list somebody as on with you whose leave had not loaded yet.
 *
 * Nobody absent, on leave or resting is listed, and never a reason: `workedTimes` only answers for a worked
 * day, and the card names a colleague's SHIFT, never why somebody is missing from it. A colleague working
 * with no times recorded is listed apart, "times not recorded" — never as not on with you, which the card
 * cannot know (team-overlap.js, rule 7); and a role with one says "No confirmed overlap", never "Nobody on at
 * the same time" (`noOverlapWords`).
 */

import { teamMembers, TEAM_GRADES, hasTeamGradeLine, MONTH_NAMES, isWorkedShift } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { DAY_NAMES, DAY_NAMES_FULL, parseISODate } from './date-format.js';
import { isBeforeMemberStart } from './override-utils.js';
import { worstKnowledge, decideDisplay } from './calendar-data-state.js';
import { workedTimes, whoIsOnWith, togetherWords } from './team-overlap.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * Local midnight of `iso`, moved by `by` days. Parsed with `parseISODate` (local noon), never
 * `new Date(str)`, which is UTC midnight and the previous day anywhere behind UTC.
 * @param {string} iso @param {number} [by] @returns {Date}
 */
export function dayOf(iso, by = 0) {
    const d = parseISODate(iso);
    d.setDate(d.getDate() + by);
    d.setHours(0, 0, 0, 0);
    return d;
}

/** "Friday 27 November" — the card's date, read to keep in mind rather than squeezed between arrows.
 *  @param {Date} d @returns {string} */
export const cardDate = (d) => `${DAY_NAMES_FULL[d.getDay()]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;

/**
 * Is `iso` a day before `today`'s? The card answers for today and later only (the header). Compared as local
 * dates, so 23:59 today is still today.
 * @param {string} iso @param {Date} today @returns {boolean}
 */
export function isPastDay(iso, today) {
    const t = new Date(today);
    t.setHours(0, 0, 0, 0);
    return dayOf(iso).getTime() < t.getTime();
}

/** How many weeks after this one the card is offered for. @type {number} */
export const ONWITH_WEEKS_AHEAD = 3;

/**
 * The last day the card is offered for: the Saturday that ends the week `ONWITH_WEEKS_AHEAD` weeks after this
 * one, a week running Sunday to Saturday as Team View's does. On a Saturday this week ends today, so on Saturday
 * 28 November the last day is Saturday 19 December, and from Sunday 29 November it is Saturday 26 December.
 * @param {Date} today @returns {Date} local midnight of that Saturday
 */
export function lastOfferedDay(today) {
    const t = new Date(today);
    t.setHours(12, 0, 0, 0);   // noon: a day added across a clock change stays on its date
    t.setDate(t.getDate() + (6 - t.getDay()) + 7 * ONWITH_WEEKS_AHEAD);
    t.setHours(0, 0, 0, 0);
    return t;
}

/**
 * Is the card offered for `iso`? Today and later (`isPastDay`), up to `lastOfferedDay` — and Boxing Day whenever
 * it is still to come, however far ahead (owner, 28 Nov 2026). The day panel's button, the card and Team View's
 * redraw all ask this, so the three never disagree.
 * @param {string} iso @param {Date} today @returns {boolean}
 */
export function onWithOffered(iso, today) {
    if (isPastDay(iso, today)) return false;
    if (/^\d{4}-12-26$/.test(iso)) return true;
    return dayOf(iso).getTime() <= lastOfferedDay(today).getTime();
}

/**
 * WHO COUNTS AS A COLLEAGUE: everybody Team View draws, across all three grade tabs — the ONE predicate both
 * ask, `hasTeamGradeLine` (roster-data.js: not `hidden`, a role in `TEAM_GRADES`) — and, on top, nobody
 * before their start date. `hidden` is the only exclusion, as the grid and every picker filter: management
 * and Other Staff logins are hidden rows (hidden-member-visibility.test.mjs pins that coupling, and refuses a
 * listing surface that grows a rule of its own). Sorted by name, which is the order a tie keeps
 * (team-overlap.js, rule 5). The card then groups them by `role`.
 * @param {import('./roster-data.js').TeamMember} shown @param {Date} date @returns {any[]}
 */
export function colleaguesOf(shown, date) {
    return teamMembers
        .filter(m => m !== shown && hasTeamGradeLine(m) && !isBeforeMemberStart(m, date))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The roles the card lists, in order: the shown member's own first, then the rest in the grade tabs' order.
 * @param {string} own @returns {string[]}
 */
export function rolesInOrder(own) {
    return TEAM_GRADES.includes(own) ? [own, ...TEAM_GRADES.filter(g => g !== own)] : [...TEAM_GRADES];
}

/**
 * @typedef {(member: any, date: Date) => { text: string, cls: string, label?: string }} CellDisplay
 *   Team View's own cell: `text` is markup, already escaped; `cls` its tint class; `label` its words.
 */

/**
 * A shift as the grid's cell draws it: the same tint class, emoji and text, read out as the cell's label. A
 * neighbouring day's shift says whose day it is ("Fri") inside the chip.
 * @param {CellDisplay} cellDisplay @param {TeamMember|null|undefined} member @param {Date} date
 * @param {boolean} [sameDay]  false for a neighbouring day's shift
 * @returns {string}
 */
function shiftChip(cellDisplay, member, date, sameDay = true) {
    const { text, cls, label } = cellDisplay(member, date);
    const when = sameDay ? '' : `<span class="tv-onwith-day">${DAY_NAMES[date.getDay()]}</span> `;
    const said = (sameDay ? '' : `${DAY_NAMES_FULL[date.getDay()]}: `) + (label ?? '');
    return `<span class="tv-onwith-shift ${cls}"><span aria-hidden="true">${when}${text}</span>`
        + `<span class="visually-hidden">${escapeHtml(said)}</span></span>`;
}

/**
 * A role's line when nobody in it is listed as on with the member. "Nobody on at the same time" can be
 * claimed only when every colleague's hours are known: one working with no times recorded (listed beneath,
 * "Also working, times not recorded") may be on with them, so with even one the line says only what is known,
 * "No confirmed overlap" — the other line above it would contradict it. Asked per role, as the line is drawn per role.
 * @param {number} timesUnknown how many of the role's colleagues are working with no times recorded, that day or on
 *   a neighbouring day whose untimed work could reach the member's shift (team-overlap.js rule 8)
 * @returns {string}
 */
export function noOverlapWords(timesUnknown) {
    return timesUnknown > 0 ? 'No confirmed overlap' : 'Nobody on at the same time';
}

/**
 * The card for `onWith`, or nothing when there is none, or when its date is past.
 * @param {object} args
 * @param {{ name: string, iso: string }|null} args.onWith  whose shift, on which date
 * @param {(member: any, date: Date) => { shift: string, rdwTime: string }} args.effectiveDay  Team View's resolution
 * @param {CellDisplay} args.cellDisplay  Team View's cell for a member on a date
 * @param {(year: number, month: number) => string} args.monthKey  the ONE spelling of a month's key
 * @param {Date} args.today  the clock, handed in so the past-day rule is testable at its boundary
 * @returns {{ html: string, months: string[], dates: Date[] }}  the markup, the months it reads (for Try
 *   again) and the three dates it reads (for the shared fetch)
 */
export function buildOnWithCard({ onWith, effectiveDay, cellDisplay, monthKey, today }) {
    const none = { html: '', months: [], dates: [] };
    const shown = onWith ? teamMembers.find(m => m.name === onWith.name) : null;
    if (!onWith || !shown || !onWithOffered(onWith.iso, today)) return none;
    const date = dayOf(onWith.iso);
    const dates = [dayOf(onWith.iso, -1), date, dayOf(onWith.iso, 1)];
    const months = [...new Set(dates.map(d => monthKey(d.getFullYear(), d.getMonth())))];
    const name = escapeHtml(shown.name);
    const shell = (/** @type {string} */ mine, /** @type {string} */ body) =>
        `<section class="tv-onwith" id="tvOnWith" aria-labelledby="tvOnWithTitle tvOnWithWhen">`
        + `<div class="tv-onwith-head"><h2 class="tv-onwith-title" id="tvOnWithTitle" tabindex="-1"><span aria-hidden="true">👥</span> On with ${name}</h2>`
        + `<button type="button" class="tv-onwith-hide" id="tvOnWithHide" aria-label="Hide who’s on with ${name}">Hide</button></div>`
        + `<p class="tv-onwith-mine"><span id="tvOnWithWhen">${cardDate(date)}</span>${mine}</p>`
        + body + '</section>';

    const display = decideDisplay(worstKnowledge(months));
    // A FAILED READ OFFERS ITS OWN TRY AGAIN. The card can need a month the grid does not (a
    // Saturday ending a month, a Sunday the 1st), so the grid's Try again may not be on screen; Team View wires
    // this one to re-read the card's `months` with the week's.
    if (display === 'unavailable') {
        return { html: shell('', '<p class="tv-onwith-note" role="alert">Couldn’t check who is on — shift changes couldn’t be loaded.'
            + '<button type="button" class="tv-retry" id="tvOnWithRetry">Try again</button></p>'), months, dates };
    }
    if (display === 'loading') {
        return { html: shell('', '<p class="tv-onwith-note" role="status">Checking who is on — loading shift changes.</p>'), months, dates };
    }

    const myDay = effectiveDay(shown, date);
    const mine = workedTimes(myDay);
    if (!mine) return { html: shell('', `<p class="tv-onwith-note">${name} has no shift with times that day.</p>`), months, dates };

    const people = colleaguesOf(shown, date);
    const days = new Map(people.map(m => [m, dates.map(d => effectiveDay(m, d))]));   // the day before, the day, the day after
    const { together, timesUnknown, mayOverlap } = whoIsOnWith(mine, people.map(m => {
        const [prev, day, next] = /** @type {any[]} */ (days.get(m));
        return { key: m, prev: workedTimes(prev), day: workedTimes(day), next: workedTimes(next), worksDay: isWorkedShift(day.shift),
            worksPrev: isWorkedShift(prev.shift), worksNext: isWorkedShift(next.shift) };
    }));

    // One row a colleague; a colleague with two stretches (an overnight either side as well as the day's) has
    // a line for each, the name beside the first (`data-lines`, index.css).
    const row = (/** @type {{ name: string }} */ m, /** @type {string} */ cells, /** @type {number} */ lines) =>
        `<li class="tv-onwith-row"${lines > 1 ? ` data-lines="${lines}"` : ''}><span class="tv-onwith-name">${escapeHtml(m.name)}</span>${cells}</li>`;
    const sections = rolesInOrder(shown.role).map(role => {
        const on = together.filter(t => t.key.role === role).map(({ key: m, spans }) => row(m, spans.map(sp =>
            shiftChip(cellDisplay, m, dates[sp.day + 1], sp.day === 0)
            + `<span class="tv-onwith-when"><span class="visually-hidden">together </span>${togetherWords(mine, sp)}</span>`).join(''), spans.length));
        const unknown = timesUnknown.filter(m => m.role === role).map(m => row(m, shiftChip(cellDisplay, m, date), 1));
        const id = `tvOnWithRole-${escapeHtml(role)}`;
        // Each role's count beside it (index-loading.css): the colleagues CONFIRMED on with you, the list the heading
        // names. A colleague whose times are not recorded is listed under "Also working" and is not counted (the Satin
        // check, 11 Dec 2026): counted, "CEA 2" stood over "No confirmed overlap".
        const count = on.length ? ` data-count="${on.length}"` : '';
        return `<div class="tv-onwith-group"><h3 class="tv-onwith-role" id="${id}"${count}>${escapeHtml(role)}</h3>`
            + (on.length ? `<ul class="tv-onwith-list" aria-labelledby="${id}">${on.join('')}</ul>`
                // …and a colleague whose untimed work last night (or tomorrow) could reach the shift is not "nobody"
                // either (team-overlap.js rule 8): named by no row, but the line says only what is known.
                : `<p class="tv-onwith-none">${noOverlapWords(unknown.length + mayOverlap.filter(m => m.role === role).length)}</p>`)
            + (unknown.length ? '<p class="tv-onwith-sub">Also working, times not recorded</p>'
                + `<ul class="tv-onwith-list">${unknown.join('')}</ul>` : '') + '</div>';
    }).join('');
    return { html: shell(shiftChip(cellDisplay, shown, date), `<div class="tv-onwith-roles">${sections}</div>`), months, dates };
}

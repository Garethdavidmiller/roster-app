// @ts-check
/**
 * calendar-team-onwith.js — Team Week View's "On with" card: the colleagues whose duties overlap one member's shift
 * on one date, by role, above the week grid (owner decision: "Who's on with me?"). Opened from the day panel
 * through `showWhoIsOn` (calendar-team-view.js).
 *
 * Owns: who counts as a colleague, the card's words and markup, which months it reads, and which dates it answers
 * for.
 * Does NOT own: the overlap arithmetic (team-overlap.js); which shift anybody is on or how it LOOKS (Team View's
 * `effectiveDay` and `cellDisplay`, handed in, so card and grid cannot disagree); fetching (Team View's SHARED
 * month fetch, never one of its own: CALENDAR_DATA.md 6).
 *
 * THREE RULES (owner decision: "very ugly and clunky. It also needs to be by role. I do not need to see who I am on
 * in the past with either"):
 * - BY ROLE: one section per grade tab, the member's own role first (`rolesInOrder`), never one mixed list.
 * - TODAY TO THREE WEEKS AHEAD (`onWithOffered`), as a roster further out is not yet the one people work, except
 *   Boxing Day, always offered. A date outside that reached another way (a panel open over midnight) draws none.
 * - ONE LINE A COLLEAGUE: the name, their shift as the grid draws it, and the stretch together (`togetherWords`),
 *   in three fixed tracks so rows line up and none wraps at 320px. Colleagues whose times share no minute are NOT
 *   listed: the grid beneath shows them.
 *
 * THREE DAYS, NOT ONE. The day before is read for a colleague's overnight still on in the morning, the day after
 * for the early a member's own overnight meets. Either can fall outside the week, or the month, so the card says
 * which months it reads, and is WITHHELD like the grid while any is unknown: a half-read card would list somebody
 * whose leave had not loaded.
 *
 * Nobody absent, on leave or resting is listed, and never a reason why. A colleague working with no times recorded
 * is listed apart, "times not recorded", never as not on with you, which the card cannot know (team-overlap.js,
 * rule 7; `noOverlapWords`).
 */

import { teamMembers, TEAM_GRADES, hasTeamGradeLine, MONTH_NAMES, isWorkedShift } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { DAY_NAMES, DAY_NAMES_FULL, parseISODate } from './date-format.js';
import { isBeforeMemberStart } from './override-utils.js';
import { worstKnowledge, decideDisplay } from './calendar-data-state.js';
import { workedTimes, whoIsOnWith, togetherWords } from './team-overlap.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * Local midnight of `iso`, moved by `by` days. `parseISODate` (local noon), never `new Date(str)`, which is UTC
 * midnight and the previous day anywhere behind UTC.
 * @param {string} iso @param {number} [by] @returns {Date}
 */
export function dayOf(iso, by = 0) {
    const d = parseISODate(iso);
    d.setDate(d.getDate() + by);
    d.setHours(0, 0, 0, 0);
    return d;
}

/** "Friday 27 November": the card's date. @param {Date} d @returns {string} */
export const cardDate = (d) => `${DAY_NAMES_FULL[d.getDay()]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;

/**
 * Is `iso` before `today`? Compared as local dates, so 23:59 today is still today.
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
 * The last day the card is offered for: the Saturday that ends the week `ONWITH_WEEKS_AHEAD` weeks after this one,
 * Sunday to Saturday. On Saturday 28 November that is 19 December; from Sunday 29 November, 26 December.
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
 * Is the card offered for `iso`? Today to `lastOfferedDay`, and any Boxing Day still to come, however far ahead
 * (owner decision). The day panel's button and the card both ask this, so they never disagree.
 * @param {string} iso @param {Date} today @returns {boolean}
 */
export function onWithOffered(iso, today) {
    if (isPastDay(iso, today)) return false;
    if (/^\d{4}-12-26$/.test(iso)) return true;
    return dayOf(iso).getTime() <= lastOfferedDay(today).getTime();
}

/**
 * WHO COUNTS AS A COLLEAGUE: everybody Team View draws (`hasTeamGradeLine`), and nobody before their start date.
 * `hidden` is the only exclusion, as everywhere else: management and Other Staff logins are hidden rows
 * (hidden-member-visibility.test.mjs refuses a surface with a rule of its own). Sorted by name, the order a tie
 * keeps (team-overlap.js, rule 5).
 * @param {import('./roster-data.js').TeamMember} shown @param {Date} date @returns {any[]}
 */
export function colleaguesOf(shown, date) {
    return teamMembers
        .filter(m => m !== shown && hasTeamGradeLine(m) && !isBeforeMemberStart(m, date))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/** The member's own role first, then the rest in the grade tabs' order. @param {string} own @returns {string[]} */
export function rolesInOrder(own) {
    return TEAM_GRADES.includes(own) ? [own, ...TEAM_GRADES.filter(g => g !== own)] : [...TEAM_GRADES];
}

/**
 * @typedef {(member: any, date: Date) => { text: string, cls: string, label?: string }} CellDisplay
 *   Team View's own cell: `text` is markup, already escaped; `cls` its tint class; `label` its words.
 */

/**
 * A shift as the grid's cell draws it, read out as the cell's label. A neighbouring day's shift says whose day it
 * is ("Fri").
 * @param {CellDisplay} cellDisplay @param {TeamMember|null|undefined} member @param {Date} date
 * @param {boolean} [sameDay] false for a neighbouring day's shift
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
 * A role's line when nobody in it is listed as on with the member. "Nobody on at the same time" can be claimed only
 * when every colleague's hours are known: one working with no times recorded may be on with them.
 * @param {number} timesUnknown how many of the role's colleagues are working with no times recorded, that day or on
 *   a neighbouring day whose untimed work could reach the member's shift (team-overlap.js rule 8)
 * @returns {string}
 */
export function noOverlapWords(timesUnknown) {
    return timesUnknown > 0 ? 'No confirmed overlap' : 'Nobody on at the same time';
}

/**
 * Which role starts the second column on a wide screen: the split whose taller column is shortest, in the order they are read.
 * SHARED OUT HERE, NEVER BY `column-count`: after a window widened, Safari kept the columns as tall as a phone's wrapped name had
 * made them, and the card ended in 12px of nothing (28 Dec 2026). A phone stands the two columns one over the other.
 * @param {number[]} lines how many lines each role takes, in order
 * @returns {number} the index of the first role in the second column
 */
export function secondColumnFrom(lines) {
    const sum = (/** @type {number[]} */ of) => of.reduce((n, x) => n + x, 0);
    let best = lines.length, least = Infinity;
    for (let cut = 1; cut < lines.length; cut++) {
        const tall = Math.max(sum(lines.slice(0, cut)), sum(lines.slice(cut)));
        if (tall <= least) { best = cut; least = tall; }
    }
    return best;
}

/**
 * The card for `onWith`, or nothing when there is none, or when its date is not offered.
 * @param {object} args
 * @param {{ name: string, iso: string }|null} args.onWith whose shift, on which date
 * @param {(member: any, date: Date) => { shift: string, rdwTime: string }} args.effectiveDay Team View's resolution
 * @param {CellDisplay} args.cellDisplay Team View's cell for a member on a date
 * @param {(year: number, month: number) => string} args.monthKey the ONE spelling of a month's key
 * @param {Date} args.today
 * @returns {{ html: string, months: string[], dates: Date[] }} the markup, the months it reads (for Try again) and
 *   the three dates it reads (for the shared fetch)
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
    // ITS OWN TRY AGAIN: the card can need a month the grid does not (a Saturday ending a month, a Sunday the 1st),
    // so the grid's may not be on screen.
    if (display === 'unavailable') {
        return { html: shell('', '<p class="tv-onwith-note" role="alert"><span aria-hidden="true">⚠</span> Couldn’t check who is on — shift changes couldn’t be loaded.'
            + '<button type="button" class="btn-action btn-secondary card-retry-btn" id="tvOnWithRetry">Try again</button></p>'), months, dates };
    }
    if (display === 'loading') {
        return { html: shell('', '<p class="tv-onwith-note" role="status">Checking who is on — loading shift changes.</p>'), months, dates };
    }

    const myDay = effectiveDay(shown, date);
    const mine = workedTimes(myDay);
    if (!mine) return { html: shell('', `<p class="tv-onwith-note">${name} has no shift with times that day.</p>`), months, dates };

    const people = colleaguesOf(shown, date);
    const days = new Map(people.map(m => [m, dates.map(d => effectiveDay(m, d))]));
    const { together, timesUnknown, mayOverlap } = whoIsOnWith(mine, people.map(m => {
        const [prev, day, next] = /** @type {any[]} */ (days.get(m));
        return { key: m, prev: workedTimes(prev), day: workedTimes(day), next: workedTimes(next), worksDay: isWorkedShift(day.shift),
            worksPrev: isWorkedShift(prev.shift), worksNext: isWorkedShift(next.shift) };
    }));

    // A colleague with two stretches (an overnight as well as the day's) has a line for each, the name beside the
    // first.
    const row = (/** @type {{ name: string }} */ m, /** @type {string} */ cells, /** @type {number} */ lines) =>
        `<li class="tv-onwith-row"${lines > 1 ? ` data-lines="${lines}"` : ''}><span class="tv-onwith-name">${escapeHtml(m.name)}</span>${cells}</li>`;
    /** @type {number[]} */ const lines = [];   // how many each role takes, its heading as one and a half
    const sections = rolesInOrder(shown.role).map(role => {
        const on = together.filter(t => t.key.role === role).map(({ key: m, spans }) => row(m, spans.map(sp =>
            shiftChip(cellDisplay, m, dates[sp.day + 1], sp.day === 0)
            + `<span class="tv-onwith-when"><span class="visually-hidden">together </span>${togetherWords(mine, sp)}</span>`).join(''), spans.length));
        const unknown = timesUnknown.filter(m => m.role === role).map(m => row(m, shiftChip(cellDisplay, m, date), 1));
        const id = `tvOnWithRole-${escapeHtml(role)}`;
        lines.push(1.5 + (on.length ? 0 : 1) + (unknown.length && unknown.length + 1)
            + together.reduce((n, t) => n + (t.key.role === role ? t.spans.length : 0), 0));
        // Only the colleagues CONFIRMED on with you: counting one whose times are not recorded would stand "CEA 2"
        // over "No confirmed overlap".
        const count = on.length ? ` data-count="${on.length}"` : '';
        return `<div class="tv-onwith-group"><h3 class="tv-onwith-role" id="${id}"${count}>${escapeHtml(role)}</h3>`
            + (on.length ? `<ul class="tv-onwith-list" role="list" aria-labelledby="${id}">${on.join('')}</ul>`
                // Untimed work last night (or tomorrow) that could reach the shift is not "nobody" either (rule 8).
                : `<p class="tv-onwith-none">${noOverlapWords(unknown.length + mayOverlap.filter(m => m.role === role).length)}</p>`)
            + (unknown.length ? '<p class="tv-onwith-sub">Also working, times not recorded</p>'
                + `<ul class="tv-onwith-list" role="list">${unknown.join('')}</ul>` : '') + '</div>';
    });
    const cut = secondColumnFrom(lines), column = (/** @type {string[]} */ of) => `<div class="tv-onwith-col">${of.join('')}</div>`;
    return { html: shell(shiftChip(cellDisplay, shown, date), `<div class="tv-onwith-roles">${column(sections.slice(0, cut))}${column(sections.slice(cut))}</div>`), months, dates };
}

// @ts-check
/**
 * trains-next-card.js — draws "Next out" (trains-next.js) into #trNext, the first card on the Trains page (owner, 13 Dec
 * 2026: option A of ROADMAP.md → "Trains page — what comes after the preview", B).
 *
 * TIMETABLED, AND SAYS SO. Live running — a delay, a platform, a cancellation — is Realtime Trains', which the card's
 * foot links to (trains.html → #trNextLive); the card never presents a timetabled time as live (owner, 12 Dec 2026).
 *
 * Each train is one row a colleague on the gateline reads in a glance, left to right: WHEN (the departure, with "in 4 min"
 * under it), WHERE (the far end in full) and the first stops; its line is the coloured rail down the row's edge (Satin).
 * A tap opens the line's tag — the same tags as the station cards — and every stop with its time. Nothing is guessed: no platform and no length, which a
 * passenger timetable does not print (the roadmap's open question for the owner).
 *
 * The notes are the page's own words, reused rather than retyped: Christmas Day's (`CHRISTMAS_ANSWER`), a holiday's
 * (`holidayNote`), the further changes until 10 January (`renderFurtherChanges`), and an ended timetable.
 */
import { STATIONS, TIMETABLES, CHANGE_DATE, FURTHER_CHANGES_UNTIL, DEC_VALID_UNTIL } from './trains-data.js';
import { escapeHtml as esc } from './roster-data.js';
import { routeTag } from './trains-routes.js';
import { nextOut, countdownWords, NEXT_COUNT } from './trains-next.js';
import { holidayOf, holidayNote, CHRISTMAS_ANSWER, BOXING_DAY_LINE, NO_TRAINS_CHRISTMAS } from './trains-render-journey.js';
import { railwayToday } from './trains-change.js';

const DATES = Object.freeze({ change: CHANGE_DATE, festiveUntil: FURTHER_CHANGES_UNTIL, validUntil: DEC_VALID_UNTIL });
const KIND_WORDS = /** @type {const} */ ({ SX: 'Weekday', SO: 'Saturday', SU: 'Sunday' });
/** How many stops a row names before "and N more". */
const FIRST_STOPS = 3;

/** One train as its row. @param {import('./trains-next.js').NextTrain} t */
function rowHtml(t) {
    const stops = t.stops.filter(s => s.crs !== t.to);
    const named = stops.slice(0, FIRST_STOPS).map(s => esc(STATIONS[s.crs] ?? s.crs));
    const more = stops.length - named.length;
    const calls = stops.length ? `Calls at ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}` : 'Non-stop';
    const when = t.day ? `<span class="tr-next-day">${esc(t.day)}</span>` : `<span class="tr-next-in${t.inMinutes <= 5 ? ' tr-next-in--soon' : ''}">${countdownWords(t.inMinutes)}</span>`;
    const all = t.stops.map(s => `<li><span class="tr-next-stop-time">${esc(s.time)}</span> ${esc(STATIONS[s.crs] ?? s.crs)}</li>`).join('');
    return `<li class="tr-next-row" data-route="${t.route}" data-key="${esc(t.dep + t.to + (t.day ?? ''))}"><details><summary>`
        + `<span class="tr-next-when"><span class="tr-next-time">${esc(t.dep)}</span>${when}</span>`
        // The row names where and when; its LINE is the rail down its edge (Satin), and its tag heads the opened stops.
        // Beside the name, the tag took a line of its own after a long one ("Aylesbury Vale Parkway"), so Satin's card
        // stood taller than today's by however many long names were due (the review, 13 Dec 2026).
        + `<span class="tr-next-what"><span class="tr-next-dest">${esc(STATIONS[t.to] ?? t.to)}</span>`
        + `<span class="tr-next-calls">${calls}</span></span></summary>`
        + `<p class="tr-next-line"><span class="tr-route-tag" data-route="${t.route}">${esc(routeTag(t.route))}</span></p>`
        + (all ? `<ol class="tr-next-stops" aria-label="Every stop">${all}</ol>` : '')
        + `</details></li>`;
}

/**
 * Draw the card for `now`.
 * @param {Date} now  London's clock (`londonNow`)
 * @param {{ more: boolean }} state  "Show more" pressed
 */
export function renderNext(now, state) {
    const box = document.getElementById('trNext');
    if (!box) return;
    const count = state.more ? NEXT_COUNT * 2 : NEXT_COUNT;
    const r = nextOut(now, { timetables: TIMETABLES, dates: DATES, count, holidayOf });
    const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const hint = document.getElementById('trNextHint');
    // The clock leads the hint rather than a chip: a section's chip is hidden while it is open (Satin, §6.2).
    // Christmas Day runs no timetable at all, so the hint names the day rather than the books' ordinary Friday.
    if (hint) hint.textContent = r.ended ? 'Both timetables on this page have ended'
        : `It is ${clock} · ${r.holiday === 'Christmas Day' ? 'Christmas Day' : `${KIND_WORDS[r.kind]} timetable`}`;
    // The Christmas caveat above the fold (#trFestive, the overview's renderOverview writes it) already leads with "no
    // trains today" on Christmas Day, so the answer below it does not say it again — only where Boxing Day's trains are.
    const festive = document.getElementById('trFestive');
    const saidAbove = !!festive && !festive.hidden && holidayOf(now) === 'Christmas Day';
    /** @type {string[]} */
    const notes = [];
    if (r.ended || (!r.trains.length && r.booksEnd)) notes.push('<p class="card-explainer tr-lead">There are no next trains to show. Use Realtime Trains, below, for today’s.</p>');
    else if (r.holiday === 'Christmas Day' || (r.christmas && !r.trains.length)) notes.push(saidAbove ? BOXING_DAY_LINE : CHRISTMAS_ANSWER);
    else if (r.holiday) notes.push(holidayNote(railwayToday(now)));
    const list = r.trains.length ? `<ol class="tr-next-list">${r.trains.map(rowHtml).join('')}</ol>` : '';
    // Where the list stops short of a holiday, it says why. Christmas Day has no trains at all; on Christmas Day itself
    // the answer above already points at Boxing Day's, so nothing is said twice.
    const christmasShown = notes.includes(CHRISTMAS_ANSWER) || notes.includes(BOXING_DAY_LINE);
    const stopped = !r.stoppedAt || christmasShown
        ? (r.booksEnd && r.trains.length ? '<p class="card-explainer tr-note tr-next-stopped"><strong>The timetables on this page end here.</strong> For later trains, use Realtime Trains, below.</p>' : '')
        : r.stoppedAt === 'Christmas Day' ? `<p class="card-explainer tr-note tr-next-stopped"><strong>${NO_TRAINS_CHRISTMAS}</strong> The list ends with Christmas Eve’s last train.</p>`
        : `<p class="card-explainer tr-note tr-next-stopped"><strong>${esc(r.stoppedAt.charAt(0).toUpperCase() + r.stoppedAt.slice(1))}’s trains are not on this page.</strong></p>`;
    // "Show fewer" stays whenever more is shown, even where the longer list has since run into a stop — or it could
    // not be folded back (the review, 13 Dec 2026).
    const moreBtn = state.more || (r.trains.length >= NEXT_COUNT && !r.stoppedAt && !r.booksEnd)
        ? `<button type="button" class="tr-more" id="trNextMore" aria-expanded="${state.more}">${state.more ? 'Show fewer' : 'Show six more'}</button>` : '';
    // A row someone has opened to read its stops stays open through the minute's redraw (it is keyed by its train),
    // and so does the focus — on a row, or on Show more just pressed — otherwise the list snapped shut under the reader
    // every minute, and a press of Show more dropped the focus to the page. (`details[open]`, not `:has`, so a browser
    // without `:has` cannot take the rest of the page's drawing down with it.)
    const opened = new Set([...box.querySelectorAll('.tr-next-row details[open]')].map(d => /** @type {HTMLElement|null} */ (d.closest('.tr-next-row'))?.dataset.key));
    const active = /** @type {HTMLElement|null} */ (document.activeElement);
    const focusedRow = box.contains(active) ? /** @type {HTMLElement|null} */ (active?.closest('.tr-next-row') ?? null)?.dataset.key : undefined;
    const focusedMore = active?.id === 'trNextMore';
    box.innerHTML = notes.join('') + list + stopped + moreBtn;
    for (const row of /** @type {HTMLElement[]} */ ([...box.querySelectorAll('.tr-next-row')])) {
        if (opened.has(row.dataset.key)) row.querySelector('details')?.setAttribute('open', '');
        if (focusedRow && row.dataset.key === focusedRow) /** @type {HTMLElement|null} */ (row.querySelector('summary'))?.focus({ preventScroll: true });
    }
    if (focusedMore) document.getElementById('trNextMore')?.focus({ preventScroll: true });
}

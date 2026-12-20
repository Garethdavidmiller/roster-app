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
 * The notes are the page's own words, reused rather than retyped: Christmas Day's (`CHRISTMAS_ANSWER`,
 * `NO_TRAINS_CHRISTMAS`) and a holiday's (`holidayNote`), from trains-render-journey.js. The further changes until 10 January
 * are not this module's: they are the Christmas caveat under the card's header (#trFestive), which trains-cards.js →
 * `renderOverview` writes (`festiveLine`) on every whole-page draw, and which this card only reads.
 *
 * ── WHAT A REDRAW KEEPS ───────────────────────────────────────────────────────────────────────────
 * The card is drawn on every press anywhere on the page, and each minute. A draw that would write the same HTML writes
 * nothing, as every other card's (trains-cards.js → `setHTML`), so a screen reader's place in the list is not reset by a
 * press on another card. A draw that does change it keeps what its reader had: a row they opened, and the focus — on a
 * row, or on Show more. Focus on what has GONE (the train left, or the list shrank and took Show fewer with it) goes to the
 * first row, or with no rows to the card's chevron: never to the page, from which the next Tab starts at the top.
 */
import { STATIONS, TIMETABLES, TIMETABLE_DATES as DATES } from './trains-data.js';
import { escapeHtml as esc } from './html-utils.js';
import { routeTag } from './trains-routes.js';
import { nextOut, countdownWords, NEXT_COUNT } from './trains-next.js';
import { holidayNote, CHRISTMAS_ANSWER, CHRISTMAS_NONE, NO_TRAINS_CHRISTMAS } from './trains-render-journey.js';
import { showMoreWords } from './trains-render.js';
import { holidayOf } from './trains-service-day.js';
import { JOURNEY_PLANNER_URL, clockOf } from './trains-change.js';

/** Each kind of day as a title opens with it ("Weekday timetable")… */
const KIND_WORDS = /** @type {const} */ ({ SX: 'Weekday', SO: 'Saturday', SU: 'Sunday' });
/** …and mid-phrase, in sentence case ("Usual weekday times shown"): Saturday and Sunday are names, a weekday is not (Trains
 *  audit, 15 Dec 2026: "Usual Weekday" on the Christmas bank holiday and New Year's Day). */
const KIND_INLINE = /** @type {const} */ ({ SX: 'weekday', SO: 'Saturday', SU: 'Sunday' });
/** What a row says in place of a countdown when its time is only a reference (`nextOut` → `reference`). */
const USUAL = 'Usual';
/** A day's name to open a line with ("the Christmas bank holiday" → "The Christmas bank holiday"). @param {string} name */
const capital = (name) => name.charAt(0).toUpperCase() + name.slice(1);
/** The journey planner, as a link in a sentence — as the page's other holiday lines write it (trains-render-journey.js). */
const PLANNER = `<a href="${JOURNEY_PLANNER_URL}" target="_blank" rel="noopener noreferrer">the journey planner</a>`;
/** How many stops a row names before "and N more". Two, not three (owner, 20 Dec 2026: "a lot of white space"): on a
 *  phone at larger text a third name wrapped the line to three, so six rows took 640px at 1.3x and only four trains
 *  showed; with two every row is two lines (486px). The next two stops tell one train from another; every stop is a tap away. */
const FIRST_STOPS = 2;
/** The card's HTML as last written, so a draw that would write the same writes nothing (the header). */
const written = new WeakMap();

/**
 * One train as its row.
 * @param {import('./trains-next.js').NextTrain} t
 * @param {string|null} [instead]  for a train whose time is only a reference (`reference`), what it says in place of
 *        the countdown ("Usual", `USUAL`): they are an ordinary day's times, kept for reference, and "in 2 min" under one
 *        read as a train actually leaving — on the gateline, to a passenger (an outside review of v29.28, 14 Dec 2026)
 */
function rowHtml(t, instead = null) {
    const stops = t.stops.filter(s => s.crs !== t.to);
    const named = stops.slice(0, FIRST_STOPS).map(s => esc(STATIONS[s.crs] ?? s.crs));
    const more = stops.length - named.length;
    const calls = stops.length ? `Calls at ${named.join(', ')}${more > 0 ? ` and ${more}\u00a0more` : ''}` : 'Non-stop';
    const when = t.day || instead ? `<span class="tr-next-day">${esc(t.day || instead || '')}</span>` : `<span class="tr-next-in${t.inMinutes <= 5 ? ' tr-next-in--soon' : ''}">${countdownWords(t.inMinutes)}</span>`;
    const all = t.stops.map(s => `<li><span class="tr-next-stop-time">${esc(s.time)}</span> ${esc(STATIONS[s.crs] ?? s.crs)}</li>`).join('');
    // Keyed by its date, time and destination — never by the words "Tomorrow" or "Today", which change at midnight under a
    // row someone has opened (an outside review, 14 Dec 2026: the 05:55 folded shut at 00:00).
    return `<li class="tr-next-row" data-route="${t.route}" data-key="${esc(`${t.date} ${t.dep} ${t.to}`)}"><details><summary>`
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
 * The notes over the list: none left, Christmas Day's "no trains", or what a holiday's trains are (`holidayNote`) — said
 * only while one is listed, never of the morning after them.
 *
 * THE PLANNER ONCE PER CARD (polish pass 2's review, 19 Dec 2026): under the Christmas line (#trFestive), which already
 * says "…check the journey planner", a note keeps its fact and drops its own planner — Boxing Day, the bank holidays,
 * New Year's Day, Christmas Eve after its last train and 00:00–03:00 on the 26th each said it twice, back to back, as
 * Find a train's answer did on Boxing Day (trains-render-journey.js → `festive`). On Christmas Day itself the line leads
 * with "no trains today" (`saidAbove`), so the card says nothing.
 * @param {ReturnType<typeof nextOut>} r
 * @param {import('./trains-next.js').NextTrain[]} shown
 * @param {boolean} saidAbove  the Christmas line says there are no trains today
 * @param {boolean} plannerAbove  the Christmas line is shown, pointing to the planner
 * @returns {{ notes: string[], christmasDay: boolean }}
 */
function cardNotes(r, shown, saidAbove, plannerAbove) {
    const noneLeft = r.ended || (!r.trains.length && r.booksEnd);
    const christmasDay = !noneLeft && (r.holiday === 'Christmas Day' || (r.christmas && !r.trains.length));
    if (noneLeft) return { notes: ['<p class="card-explainer tr-lead">There are no next trains to show. Use Realtime Trains, below, for today’s.</p>'], christmasDay };
    if (christmasDay) return { notes: [saidAbove ? '' : plannerAbove ? CHRISTMAS_NONE : CHRISTMAS_ANSWER], christmasDay };
    const filedRef = shown.find(t => t.filed && t.reference === t.filed);
    if (!filedRef) return { notes: [], christmasDay };
    const [y, m, d] = filedRef.date.split('-').map(Number);
    const date = new Date(y, m - 1, d, 12);
    return { notes: [holidayNote(date, holidayOf(date), { planner: !plannerAbove })], christmasDay };
}

/**
 * Where the list stops short of a holiday, it says why — under a list that reaches that stop. Christmas Day has no trains
 * at all, and its own note above (`cardNotes`), so nothing is said twice; nor is the planner, under the Christmas line.
 * @param {ReturnType<typeof nextOut>} r
 * @param {boolean} christmasDay
 * @param {boolean} plannerAbove
 */
function stoppedLine(r, christmasDay, plannerAbove) {
    if (!r.stoppedAt || christmasDay) return r.booksEnd && r.trains.length ? '<p class="card-explainer tr-note tr-next-stopped"><strong>The timetables on this page end here.</strong> For later trains, use Realtime Trains, below.</p>' : '';
    if (r.stoppedAt === 'Christmas Day') return `<p class="card-explainer tr-note tr-next-stopped"><strong>${NO_TRAINS_CHRISTMAS}</strong> The list ends with Christmas Eve’s last train.</p>`;
    // …and where they are, as every other holiday line says (owner, 15 Dec 2026): the line named what the page lacks and
    // left the colleague on the gateline to find the planner for themselves.
    // After midnight ON the holiday, the rows above are the evening before's last trains, leaving on the holiday: "the
    // rest of" its trains, so the line does not deny the rows above it (an outside review of v29.64, 17 Dec 2026).
    return `<p class="card-explainer tr-note tr-next-stopped"><strong>${r.stoppedToday ? 'The rest of ' : ''}${
        esc(r.stoppedToday ? r.stoppedAt : capital(r.stoppedAt))}’s trains are not on this page.</strong>${plannerAbove ? '' : ` Check ${PLANNER}.`}</p>`;
}

/**
 * Draw the card for `now`.
 * @param {Date} now  London's clock (`londonNow`)
 * @param {{ more: boolean }} state  "Show more" pressed
 */
export function renderNext(now, state) {
    const box = document.getElementById('trNext');
    if (!box) return;
    // Six more is always LOOKED FOR, so the button can say what pressing it adds (an outside review, 14 Dec 2026: with
    // exactly six left it said "Show six more" and added none).
    const r = nextOut(now, { timetables: TIMETABLES, dates: DATES, count: NEXT_COUNT * 2 });
    const shown = state.more ? r.trains : r.trains.slice(0, NEXT_COUNT);
    const extra = r.trains.length - shown.length;
    // A note that the list stops short belongs under the list only where the list SHOWN reaches that stop.
    const reachesEnd = extra === 0;
    const clock = clockOf(now);
    const hint = document.getElementById('trNextHint');
    // The clock leads the hint rather than a chip: a section's chip is hidden while it is open (Satin, §6.2).
    // Christmas Day runs no timetable at all, so the hint names the day rather than the books' ordinary Friday — the
    // CALENDAR day beside the clock (an outside review, 14 Dec 2026): the railway's Christmas Day runs to 03:00 on the
    // 26th, and "It is 00:35 · Christmas Day" was read as wrong. Which trains to list stays the railway day's.
    const dayName = holidayOf(now);
    const named = dayName === 'Christmas Day' || r.holiday === 'Christmas Day' ? dayName ?? 'Christmas Day' : null;
    // "Scheduled times only" in the line every glance reads (an outside review of v29.28, 14 Dec 2026): the card's
    // "not live" sat under the list, a scroll away on a phone. On a holiday whose trains are not in the books, the line
    // names the day and says whose times these are instead.
    //
    // THE LINE DESCRIBES THE TRAINS SHOWN (an outside review of v29.65, 17 Dec 2026): it described the clock's railway
    // day, so at 00:11 on 2 January, New Year's Day's last train gone, it said "New Year's Day's late trains · Usual
    // weekday times" over a list of Saturday mornings — and on New Year's Day with nothing listed, "Usual weekday times
    // shown" over nothing. It now reads the FIRST train shown: the kind of day it is filed under, and whether its time is
    // a reference (`reference`, the shared decision: trains-service-day.js). The holiday is named as the colleague's clock
    // reads it — the holiday itself on the day, "…'s late trains" after its midnight, "… from midnight" the evening before.
    const lead = shown[0] ?? null;
    const ref = !named && lead?.reference ? lead.reference : null;
    const refName = !ref || !lead ? '' : ref === dayName ? capital(ref)
        : ref === lead.filed ? `${capital(ref)}’s late trains` : `${capital(ref)} from midnight`;
    // A reference time further down a list that opens with a countdown — New Year's Eve's 00:01, at 23:50.
    const laterRef = !ref && shown.some(t => t.reference && !t.day);
    if (hint) hint.textContent = r.ended ? 'Both timetables on this page have ended'
        : named ? `It is ${clock} · ${capital(named)}`
        : !lead && dayName ? `It is ${clock} · ${capital(dayName)}`
        : !lead ? `It is ${clock} · ${KIND_WORDS[r.kind]} timetable · Scheduled times only`
        : ref ? `It is ${clock} · ${refName} · Usual ${KIND_INLINE[lead.kind]} times shown`
        : `It is ${clock} · ${KIND_WORDS[lead.kind]} timetable · ${laterRef ? 'Usual times from midnight' : 'Scheduled times only'}`;
    // The Christmas caveat above the fold (#trFestive, the overview's renderOverview writes it) already sends the reader to
    // the journey planner, and on Christmas Day leads with "no trains today" — so nothing in the card says either again
    // (`cardNotes`).
    const festive = document.getElementById('trFestive');
    const plannerAbove = !!festive && !festive.hidden;
    const { notes, christmasDay } = cardNotes(r, shown, plannerAbove && holidayOf(now) === 'Christmas Day', plannerAbove);
    // Under each time, one short word where its time is only a reference (`reference`, decided per train): the clock line
    // above says whose times they are, and "Usual Saturday" ran 12px past its column into the stops (an outside review of
    // v29.64, 17 Dec 2026).
    const list = shown.length ? `<ol class="tr-next-list">${shown.map(t => rowHtml(t, t.reference ? USUAL : null)).join('')}</ol>` : '';
    const stopped = reachesEnd ? stoppedLine(r, christmasDay, plannerAbove) : '';
    // "Not live" said ONCE on the card, wherever it is (polish pass 2's review, 19 Dec 2026): the clock line says
    // "Scheduled times only" on an ordinary day; where it names a holiday or usual times instead, the line over Realtime
    // Trains says it. With no train listed (Christmas Day) there is no time to say it of.
    const liveLead = document.getElementById('trNextLiveLead');
    if (liveLead) liveLead.textContent = `${shown.length && !hint?.textContent?.includes('Scheduled times only') ? 'Times from the timetable, not live. ' : ''}For delays, platforms and cancellations:`;
    // "Show fewer" stays whenever more is shown, even where the longer list has since run into a stop — or it could
    // not be folded back (the review, 13 Dec 2026).
    const moreBtn = state.more || extra > 0
        ? `<button type="button" class="tr-more" id="trNextMore" aria-expanded="${state.more}">${state.more ? 'Show fewer' : showMoreWords(extra)}</button>` : '';
    // A row someone has opened to read its stops stays open through the minute's redraw (it is keyed by its train),
    // and so does the focus — on a row, or on Show more just pressed — otherwise the list snapped shut under the reader
    // every minute, and a press of Show more dropped the focus to the page. (`details[open]`, not `:has`, so a browser
    // without `:has` cannot take the rest of the page's drawing down with it.)
    const html = notes.join('') + list + stopped + moreBtn;
    // The same card again writes nothing (the header): a press on another card redrew every row.
    if (written.get(box) === html) return;
    written.set(box, html);
    const opened = new Set([...box.querySelectorAll('.tr-next-row details[open]')].map(d => /** @type {HTMLElement|null} */ (d.closest('.tr-next-row'))?.dataset.key));
    const active = /** @type {HTMLElement|null} */ (document.activeElement);
    const held = !!active && box.contains(active);
    const focusedRow = held ? /** @type {HTMLElement|null} */ (active?.closest('.tr-next-row') ?? null)?.dataset.key : undefined;
    const focusedMore = active?.id === 'trNextMore';
    const focusedLink = held && active?.matches('a[href]') ? active.getAttribute('href') : null;   // the journey planner, in a note
    box.innerHTML = html;
    /** @type {HTMLElement|null} */
    let back = null;
    for (const row of /** @type {HTMLElement[]} */ ([...box.querySelectorAll('.tr-next-row')])) {
        if (opened.has(row.dataset.key)) row.querySelector('details')?.setAttribute('open', '');
        if (focusedRow && row.dataset.key === focusedRow) back = row.querySelector('summary');
    }
    if (focusedMore) back = document.getElementById('trNextMore');
    if (focusedLink) back = /** @type {HTMLElement[]} */ ([...box.querySelectorAll('a[href]')]).find(a => a.getAttribute('href') === focusedLink) ?? null;
    // What held the focus has gone — its train left, or Show fewer went with a list that had shrunk meanwhile (Trains audit,
    // 15 Dec 2026): the first row takes it, or with none the card's chevron, never the page (the header).
    if (held && !back) back = box.querySelector('.tr-next-row summary') ?? document.getElementById('trNextChevron');
    back?.focus({ preventScroll: true });
}

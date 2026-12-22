// @ts-check
/**
 * newlink-render.js — every word of HTML on the new link page (newlink.html), as pure functions.
 *
 * The coordinator (newlink-app.js) decides WHICH view is on screen; this module builds it from the generated figures
 * (newlink-data.js), the built-in proposals (link-designer-proposals.js) and the settings (newlink-config.js). Nothing
 * here reads the DOM, the clock or the network, so every surface is testable in Node (newlink-render.test.mjs).
 *
 * ── THREE RULES THE PAGE KEEPS ─────────────────────────────────────────────────────────────────
 *
 *  1. A GUIDE TO THE CHOSEN ONE, THE RECORD OF THREE. The page explains the new link against today's; what it costs is
 *     said as plainly as what it gives, side by side (`renderChanges`). The shortlist is the record, in its own folded
 *     card: there the three appear A to Z in the same shape, and nothing anywhere names a recommendation (owner decision:
 *     "three evenly").
 *  2. NOT YOUR ROSTER. A proposal's weeks are labelled as a proposal wherever drawn, numbered by week rather than
 *     dated, and framed unlike any roster surface — a dashed edge no roster wears (newlink.css) — so a screenshot cannot
 *     be mistaken for a roster.
 *  3. TEACH IN PLACE (CLAUDE.md → "Plain English that TEACHES"). Each figure is a row a colleague can read without the
 *     pack: the sheet's label, today beside it for scale, and the summing-up sentence first.
 *
 * No `title` attribute anywhere: an OS tooltip is invisible on a phone (native-surface-parity). A short form that needs
 * its long form says it to a screen reader in a visually hidden span.
 */
import { escapeHtml as esc } from './html-utils.js';
import { proposalDisplayName, proposalsAtoZ } from './link-designer-proposals.js';
// The shift rules are the Link Designer's, read rather than restated: a local copy counted a cover week only when all
// SEVEN days were SPARE, while `isCoverWeek` deliberately ignores Sunday. link-designer-design.js already loads here
// via link-designer-proposals.js.
import { DAYS, DAY_SHORT, DAY_LONG, isCoverWeek, startMinutes, classifyShift } from './link-designer-design.js';
import { SUNDAY_OVERTIME_WORDS } from './shift-words.js';

/**
 * THE WAY TO THE LINKS SELECTOR, and back from it (owner decision), the page that draws the new link on DATES. Its address takes the sheet code as `proposal`
 * (links-selector-core.js → initialChoice and choiceQuery; links-selector-core.test.mjs holds the two to one word) and
 * keeps the line this device last chose, so a link names the proposal and nothing else.
 */
export const SELECTOR_URL = './links-selector.html';
/** The Links Selector, opened on one proposal. @param {Proposal} p */
export const selectorHref = (p) => `${SELECTOR_URL}?proposal=${encodeURIComponent(p.code)}`;

/**
 * A way to the Links Selector, drawn as the pack's file rows are (`fileRow`): a row to press, led by that page's own tile
 * and with its drawer name under the words, so a colleague learns the tool's name as they meet it. `hidden` is said to a
 * screen reader only, after the words.
 * @param {string} words @param {string} href @param {string} [hidden]
 */
function selectorRow(words, href, hidden = '') {
    return `<a class="nl-file nl-onward" href="${esc(href)}"><span class="sp-ptile" aria-hidden="true" data-page="selector">🗓️</span><span class="nl-file-name">${esc(words)}${hidden ? `<span class="visually-hidden">: ${esc(hidden)}</span>` : ''}</span><span class="nl-file-meta">Links Selector</span></a>`;
}

/** @typedef {import('./newlink-data.js').Persona} Persona */
/** @typedef {import('./newlink-data.js').Row} Row */
/** @typedef {import('./newlink-data.js').PackFile} PackFile */
/** @typedef {import('./link-designer-proposals.js').Proposal} Proposal */

/** Short on screen, whole to a screen reader. @param {string} shown @param {string} said */
const short = (shown, said) => `<span aria-hidden="true">${esc(shown)}</span><span class="visually-hidden">${esc(said)}</span>`;

/** A proposal's name as every page shows it — without the built-in list's " — Dec 2026" (link-designer-proposals.js). */
export const designName = proposalDisplayName;

/** The proposals in the order this page shows them — A TO Z by name, whatever order they arrive in (rule 1): every list of
 *  the three drawn from PROPOSALS passes through this (link-designer-proposals.js → `proposalsAtoZ`). The figures' columns
 *  come from the generated data, which writes them A to Z and newlink-data.test.mjs holds it. */
export const aToZ = proposalsAtoZ;

/** What a pack file for every design is grouped and announced under — the list's heading, a row's spoken prefix and the
 *  viewer's kicker (newlink-app.js) say one thing. */
export const FOR_ALL_THREE = 'For all three';

/**
 * A 'YYYY-MM-DD' day as a local-noon Date, or null — never "Invalid Date", nor the day it rolls over to: `new Date`
 * turns 31 February into 3 March, so the parts must come back as they went in.
 * @param {string|null|undefined} iso
 */
function parseIsoDay(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], 12);
    return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}

/**
 * When the new link starts, with its preposition: "in January 2027" for a month 'YYYY-MM' (the day is not known yet —
 * owner decision), or "on 18 January 2027" for a day 'YYYY-MM-DD'. Null for anything else, so the page says nothing
 * rather than something untrue.
 * @param {string|null|undefined} starts
 */
export function startsWords(starts) {
    const month = /^(\d{4})-(\d{2})$/.exec(starts ?? '');
    if (month) {
        if (+month[2] < 1 || +month[2] > 12) return null;
        return `in ${new Date(+month[1], +month[2] - 1, 1, 12).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;
    }
    const d = parseIsoDay(starts);
    return d ? `on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : null;
}

/**
 * Whether the new link has certainly started, as the status card's "started" reads it (`startIsPast`): false for a start
 * the page cannot read, or no today. The weeks' flag and the card's hint follow it (newlink-app.js).
 * @param {string|null|undefined} starts @param {string|null|undefined} today 'YYYY-MM-DD'
 */
export const linkStarted = (starts, today) => !!startsWords(starts) && !!today && startIsPast(/** @type {string} */ (starts), today);

/**
 * Whether the link's start is certainly behind us: a day from that day; a month (day unknown) only from the next month
 * — during it "starts in January" stays true.
 * @param {string} starts 'YYYY-MM' or 'YYYY-MM-DD' @param {string} today 'YYYY-MM-DD'
 */
function startIsPast(starts, today) {
    const m = /^(\d{4})-(\d{2})$/.exec(starts);
    if (!m) return today >= starts;
    return today >= (+m[2] === 12 ? `${+m[1] + 1}-01` : `${m[1]}-${String(+m[2] + 1).padStart(2, '0')}`);
}

/**
 * The status card's body: when the new link starts, and what it is (`weeksShape`) — its name is the card's title.
 * `timetable` and `today` are 'YYYY-MM-DD'.
 * @param {{ chosen: Proposal, starts?: string|null, timetable?: string|null, today?: string|null }} o
 */
export function renderStatus({ chosen, starts = null, timetable = null, today = null }) {
    const from = startsWords(starts);
    // THE TENSE FOLLOWS THE DATE, or in January the line would still say the link "starts on 1 January 2027". ISO dates
    // compare as strings. A MONTH ('YYYY-MM') is reached on its first day (a 'YYYY-MM-DD' today compares at or after it).
    const reached = (/** @type {string|null} */ iso) => !!(iso && today && today >= iso);
    const timetableLine = reached(timetable) ? 'The new timetable started in December' : 'The new timetable comes first, in December';
    // The two words after the preposition stay together with a no-break space ("18 January", "January 2027"), else at
    // 390px "1" is stranded. "UNTIL THEN" SITS BESIDE THE START IT MEANS.
    const held = (/** @type {string} */ words) => esc(words).replace(/^(in|on) (\S+) /, '$1 $2\u00a0');
    const when = from && !reached(starts) ? `<strong>It starts ${held(from)}.</strong> Today’s link carries on until then. ${timetableLine}.` : '';
    // Once the start has come: "starts" through a month whose day is unknown, "started" once that month (or the set day)
    // is past. An unreadable start says nothing rather than something untrue.
    const began = from && reached(starts) ? `<strong>It ${startIsPast(/** @type {string} */ (starts), /** @type {string} */ (today)) ? 'started' : 'starts'} ${held(from)}.</strong>` : '';
    return `<p class="nl-callout note-box note-box--gold">${when}${began} Nothing on this page changes your roster.</p>
    ${weeksShape(chosen)}`;
}

/**
 * What the new link IS, counted from its rota: its length, set weeks and cover weeks as three figures, then what the two
 * words mean. Every card below uses them.
 * @param {Proposal} p
 */
function weeksShape(p) {
    const weeks = Object.values(p.patterns), cover = weeks.filter(isCoverWeek).length;
    const tile = (/** @type {number} */ n, /** @type {string} */ words, cls = '') => `<li class="nl-count${cls}"><b>${n}</b> <span>${words}</span></li>`;
    // "IF A COVER WEEK FALLS BADLY" IS SAID HERE, ONCE (owner decision: "for dummies"): every card uses it, and it means the
    // four shifts landing in the worst place — with the cover week's Sunday worked as overtime too, as RULES.md §3 counts
    // every worst case. AND WHAT A LINK IS, as the Link Designer says it: "the rota everyone works through in turn".
    return `<ul class="nl-counts">${tile(weeks.length, 'weeks in all')}${tile(weeks.length - cover, 'of set shifts')}${tile(cover, 'cover weeks', ' nl-count--cover')}</ul>
    <div class="nl-words"><p class="nl-lead">A <strong>link</strong> is the set of weeks everyone works through in turn: one week each, then on to
        the next, and from the last back to the first.</p>
    <p class="nl-lead">A <strong>cover week</strong> is kept free to cover leave and absence. It has four shifts between Monday and
        Saturday, set nearer the time. “If a cover week falls badly” means those four shifts land in the worst place, and its
        Sunday is worked as overtime too.</p></div>`;
}

/**
 * What changes, today against the new link: what gets better, what gets harder, and what stays — each change a row a
 * colleague reads across ("10 → 12"), with what a cover week can do to it beneath. Never one side without the other.
 * @param {{ better: ReadonlyArray<import('./newlink-guide.js').Change>, harder: ReadonlyArray<import('./newlink-guide.js').Change>, same: ReadonlyArray<string> }} c
 * @param {{ time: string, days: string[] }[]} newTimes the shift times today's link has not
 */
export function renderChanges(c, newTimes) {
    const row = (/** @type {import('./newlink-guide.js').Change} */ x) => `<li class="nl-change"><span class="nl-change-what">${esc(x.label)}</span><span class="nl-change-fig"><span class="visually-hidden">today </span><span class="nl-change-was">${figureText(x.today)}</span> <span aria-hidden="true">→</span><span class="visually-hidden">, the new link </span> <b>${figureText(x.now)}</b></span>${x.note ? `<span class="nl-change-note">${esc(x.note)}</span>` : ''}</li>`;
    const side = (/** @type {string} */ kind, /** @type {string} */ id, /** @type {string} */ icon, /** @type {string} */ title, /** @type {string} */ body) => `<section class="nl-side nl-side--${kind}" aria-labelledby="${id}"><h3 class="nl-side-h" id="${id}"><span aria-hidden="true">${icon}</span> ${title}</h3>${body}</section>`;
    const times = newTimes.length ? `<li class="nl-change"><span class="nl-change-what">New shift times to learn</span><span class="nl-change-fig"><b>${newTimes.length}</b></span><span class="nl-times">${newTimes.map(t => `<span class="nl-time">${esc(t.time.replace('-', '–'))}</span>`).join(' ')}</span></li>` : '';
    return `<p class="nl-gist nl-change-key">Counts are for one year: <span class="nl-change-was">today</span> <span aria-hidden="true">→</span><span class="visually-hidden">, then</span> <b>the new link</b></p>
    <div class="nl-common">${side('gain', 'nlGainsH', '✅', 'What gets better', `<ul class="nl-changes">${c.better.map(row).join('')}</ul>`)}
    ${side('cost', 'nlCostsH', '➖', 'What gets harder', `<ul class="nl-changes">${c.harder.map(row).join('')}${times}</ul>`)}
    ${side('same', 'nlSameH', '🟰', 'What stays the same', renderList(c.same))}</div>
    <p class="nl-note"><strong>Fatigue warnings</strong> come from the Office of Rail and Road’s good-practice list of tiring
        patterns, and are never a pass or a fail. They leave out the two that every link has: starts before 07:00, and shifts
        that change from one week to the next.</p>`;
}

/** A plain bulleted list of sentences. @param {ReadonlyArray<string>} items @param {string} [cls] */
export function renderList(items, cls = 'nl-list') {
    return `<ul class="${cls}">${items.map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
}

/**
 * Where the three differ: for each proposal, A to Z, what it does better than BOTH others and worse — the at-a-glance
 * sheet's points by its rule (newlink-data.js → DIFFERS, from edge-cost.mjs) (owner decision).
 *
 * EVENLY (rule 1): every proposal gets the same two panels, drawn as "What changes for you" draws a gain and a cost
 * (`.nl-side`), so the shape favours none. The LENGTHS are the rule's — a point is listed only where a figure is
 * clearly better, or worse, than both others — and the rule beneath says so, with what a count of points does NOT mean
 * ("which has the most ticks?" is the hurried reader's first move). The one-page comparison is offered as the pack card
 * offers it (`fileRow`), opening in the PDF viewer.
 * @param {{ differs: ReadonlyArray<import('./newlink-data.js').Differ>, rule: string, glance: PackFile|null, base: string }} o
 *   `glance` the one-page comparison from the pack — none, and the card offers no file
 */
export function renderDiffers({ differs, rule, glance, base }) {
    const slug = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const side = (/** @type {'gain'|'cost'} */ kind, /** @type {ReadonlyArray<string>} */ items) => `<div class="nl-side nl-side--${kind}">
            <h5 class="nl-side-h"><span aria-hidden="true">${kind === 'gain' ? '✅' : '➖'}</span> ${kind === 'gain' ? 'Better' : 'Worse'} than the other two</h5>${renderList(items)}</div>`;
    const one = (/** @type {import('./newlink-data.js').Differ} */ d) => `<section class="nl-differ-one" aria-labelledby="nlDiffer-${slug(d.design)}">
        <h4 class="nl-sub" id="nlDiffer-${slug(d.design)}">${esc(d.design)}</h4>${side('gain', d.better)}${side('cost', d.worse)}
    </section>`;
    const ordered = aToZ(differs.map(d => ({ ...d, name: d.design })));
    return `<div class="nl-differ">${ordered.map(one).join('')}</div>
    <p class="nl-note">${esc(rule)}</p>${glance ? `<ul class="nl-files">${fileRow(glance, base)}</ul>` : ''}`;
}

/** "…prefer earlies" → "If you prefer earlies". @param {string} who */
export const ifYou = (who) => `If you ${who.replace(/^…/, '')}`;

/**
 * A figure's words, escaped, with each no-break run ("£140 more", "8h 06m") kept as ONE unit that can still fit a
 * narrow cell: a no-break space is never a break point, so at 320px or with larger text the run overflowed into the
 * next column. As an inline-block (newlink.css → .nl-nb) the run moves whole to its own line when it can, and wraps
 * inside only when that line is too narrow.
 * @param {string} text
 */
function figureText(text) {
    return String(text).split(' ').map(w => w.includes('\u00a0') ? `<span class="nl-nb">${esc(w.replace(/\u00a0/g, ' '))}</span>` : esc(w)).join(' ');
}

/**
 * One kind of colleague's figures: a row per measure, today's beside the new link's.
 * @param {Persona} p @param {ReadonlyArray<string>} columns
 */
export function renderFigures(p, columns) {
    const head = `<thead><tr><th scope="col"><span class="visually-hidden">What</span></th>${columns.map((c, i) => `<th scope="col"${i === 0 ? ' class="nl-today"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>`;
    const body = p.rows.map(r => `<tr><th scope="row">${esc(r.label)}</th>${r.cells.map((c, i) => `<td${i === 0 ? ' class="nl-today"' : ''}>${figureText(c.text)}</td>`).join('')}</tr>`).join('');
    return `<table class="nl-fig"><caption class="visually-hidden">${esc(ifYou(p.who))}: today and the new link</caption>${head}<tbody>${body}</tbody></table>${figuresKey(p)}`;
}

/**
 * The key beneath one table, only where that table says "up to" (TEACH IN PLACE: explained only in a folded card, it went
 * unread).
 * @param {Persona} p
 */
export const figuresKey = (p) => p.rows.some(r => r.cells.some(c => /up to/.test(c.text)))
    ? '<p class="nl-fig-key">“Up to” is when a cover week falls in the worst place.</p>' : '';

/**
 * The "What it means if you…" panel: nothing chosen → the six one-line answers; one → its sentence and figures; 'all' →
 * every one. The sentence always precedes the table (Discover → Understand → Act).
 * @param {ReadonlyArray<Persona>} personas @param {ReadonlyArray<string>} columns @param {string|null} chosen  a persona id, 'all', or null
 */
export function renderPersonas(personas, columns, chosen) {
    if (!chosen) {
        return `<ul class="nl-gists">${personas.map(p => `<li><span class="nl-gist-icon" aria-hidden="true">${esc(p.icon)}</span><span><strong>${esc(ifYou(p.who))}.</strong> ${esc(p.gist)}</span></li>`).join('')}</ul>`;
    }
    const shown = chosen === 'all' ? personas : personas.filter(p => p.id === chosen);
    // A way back that says where it goes: the six short answers vanish once a tile is chosen, and pressing the chosen tile
    // again is nowhere written down.
    return shown.map(p => `<section class="nl-persona" aria-labelledby="nl-${p.id}-h">
        <h3 class="nl-persona-h" id="nl-${p.id}-h"><span aria-hidden="true">${esc(p.icon)}</span> ${esc(ifYou(p.who))}</h3>
        <p class="nl-gist">${esc(p.gist)}</p>
        ${renderFigures(p, columns)}
    </section>`).join('') + `<p class="nl-back-row"><button type="button" class="nl-back" data-persona-reset><span aria-hidden="true">←</span> Back to the six short answers</button></p>`;
}

/**
 * The tiles that choose a kind of colleague, plus "Everything": emoji over a short label in a segmented track, the
 * chosen one lifted out of it — a picker that looks pressable before it is pressed.
 * @param {ReadonlyArray<Persona>} personas @param {string|null} chosen
 */
export function renderPersonaChips(personas, chosen) {
    const tile = (/** @type {string} */ id, /** @type {string} */ icon, /** @type {string} */ label) =>
        `<button type="button" class="nl-tile${id === 'all' ? ' nl-tile--all' : ''}" data-persona="${esc(id)}" aria-pressed="${chosen === id}"><span class="nl-tile-icon" aria-hidden="true">${esc(icon)}</span><span class="nl-tile-label">${esc(label)}</span></button>`;
    return personas.map(p => tile(p.id, p.icon, p.chip)).join('') + tile('all', '📊', 'Everything');
}

/**
 * What kind of duty a cell is, by its start: the app's own classes (CLAUDE.md → Shift types), so a proposal's cell is
 * coloured as the Calendar and Link Designer colour the same shift; the pack's early/late line is the same 11:00. A
 * night would be drawn as a night, not a late, and the key would say so (`renderWeeksKey`).
 * @param {string} s  'HH:MM-HH:MM', 'RD' or 'SPARE'
 * @returns {'early'|'late'|'night'|'rest'|'cover'|'unknown'}
 */
export function dutyKind(s) {
    if (s === 'RD') return 'rest';
    if (s === 'SPARE') return 'cover';
    // The boundaries are `classifyShift`'s (link-designer-design.js), never restated. What it cannot read it calls a
    // night — right for the grid's `N:` flag, wrong here — so an unreadable value is asked first, through the same
    // strict time reading, and stays 'unknown'.
    if (startMinutes(s) === null) return 'unknown';
    return /** @type {'early'|'late'|'night'} */ (classifyShift(s));
}

/**
 * One roster cell of a proposal, coloured by its kind.
 * @param {string} s
 */
function dayCell(s) {
    const kind = dutyKind(s);
    if (kind === 'early' || kind === 'late' || kind === 'night') {
        const [from, to] = s.split('-');
        return `<td class="nl-d nl-d--${kind}"><span>${from}</span><span class="visually-hidden"> to </span><span>${to}</span></td>`;
    }
    if (kind === 'rest') return `<td class="nl-d nl-d--rest">${short('RD', 'Rest day')}</td>`;
    if (kind === 'cover') return `<td class="nl-d nl-d--cover">Cover</td>`;
    return `<td class="nl-d">${esc(s)}</td>`;
}

/**
 * One proposal's weeks, Sunday to Saturday as the paper rosters run. A cover week (`isCoverWeek`: SPARE Monday to
 * Saturday) is one cell across the week, its four shifts not yet set. Its Sunday is not contracted, so one written as
 * anything but SPARE keeps its own cell beside it. `winner`: the id of the proposal chosen as the new link, whose flag
 * says so — "not on your roster yet" until it has started (`started`, from `linkStarted`), and then simply the new link,
 * never claiming to BE anybody's roster — while the other two keep theirs. `calendar`: under the WINNER's weeks only,
 * the way to see them as a calendar in the Links Selector — which shows the winner alone, so a row under either of the
 * other two opened a page showing a different design from the one above it. `halves`: the guide's own grid, in two.
 * @param {Proposal} p @param {{ calendar?: boolean, winner?: string|null, started?: boolean, halves?: boolean }} [opts]
 */
export function renderWeeks(p, { calendar = false, winner = null, started = false, halves = false } = {}) {
    const weeks = Object.keys(p.patterns).sort((a, b) => +a - +b);
    const head = `<thead><tr><th scope="col">${short('Wk', 'Week')}</th>${DAYS.map(d => `<th scope="col">${short(DAY_SHORT[d], DAY_LONG[d])}</th>`).join('')}</tr></thead>`;
    const rowOf = (/** @type {string} */ w) => {
        const row = p.patterns[w];
        const lead = `<th scope="row">${esc(w)}</th>`;
        if (isCoverWeek(row)) {
            const sunday = row.sun === 'SPARE' ? '' : dayCell(row.sun);
            return `<tr class="nl-wk-cover">${lead}${sunday}<td colspan="${sunday ? 6 : 7}" class="nl-d nl-d--cover">Cover week</td></tr>`;
        }
        return `<tr>${lead}${DAYS.map(d => dayCell(row[d])).join('')}</tr>`;
    };
    const table = (/** @type {string[]} */ some, /** @type {string} */ caption) => `<table class="nl-weeks">${caption}<colgroup><col class="nl-col-wk"><col span="7"></colgroup>${head}<tbody>${some.map(rowOf).join('')}</tbody></table>`;
    const name = `<caption>${esc(designName(p))} <span class="nl-ref">${esc(p.ref)}</span></caption>`;
    // IN TWO HALVES for the guide: one above the other on a phone, reading as one table; side by side where there is room.
    const mid = Math.ceil(weeks.length / 2);
    const grid = halves ? `<div class="nl-halves">${table(weeks.slice(0, mid), name)}${table(weeks.slice(mid), `<caption class="nl-half-two"><span>Weeks ${weeks[mid]} to ${weeks[weeks.length - 1]}</span></caption>`)}</div>` : table(weeks, name);
    return `<p class="nl-flag"><span aria-hidden="true">⚠️</span> ${p.id !== winner ? 'A proposal — not your roster' : started ? 'The new link' : 'The new link — not on your roster yet'}</p>
    <div class="nl-weeks-wrap" tabindex="0" role="group" aria-label="${esc(designName(p))}’s ${weeks.length} weeks">${grid}</div>${calendar && p.id === winner ? selectorRow('See it as a calendar', selectorHref(p), designName(p)) : ''}`;
}

/**
 * The weeks of the proposals in the record, A to Z, the one shown marked. A phone shows one under its tabs; a wide screen
 * shows them side by side with no tabs (newlink.css). Each keeps its own flag, so any one cropped still says what it is.
 * @param {ReadonlyArray<Proposal>} proposals @param {string} chosen  a proposal id @param {{ calendar?: boolean, winner?: string|null, started?: boolean }} [opts]
 */
export function renderAllWeeks(proposals, chosen, opts = {}) {
    return `<div class="nl-weeks-all">${aToZ(proposals).map(p => `<div class="nl-weeks-one${p.id === chosen ? ' is-chosen' : ''}" data-weeks="${esc(p.id)}" tabindex="-1">${renderWeeks(p, opts)}</div>`).join('')}</div>`;
}

/**
 * The key ABOVE the weeks, before 26 rows of them. Sunday is said here: the grids show Sunday shifts, and their being
 * overtime was only in folded notes. A Night swatch only where a proposal has a night, so the key never explains an
 * unused colour. How the printed sheets word it is beneath the grid (`renderSheetNote`).
 * @param {ReadonlyArray<Proposal>} [proposals]
 */
export function renderWeeksKey(proposals = []) {
    const night = proposals.some(p => Object.values(p.patterns).some(r => DAYS.some(d => dutyKind(r[d]) === 'night')));
    const late = night ? 'Late — starts from 11:00 to 20:59' : 'Late — starts at 11:00 or after';
    return `<ul class="nl-key">
        <li><span class="nl-swatch nl-d--early" aria-hidden="true"></span>Early — starts before 11:00</li>
        <li><span class="nl-swatch nl-d--late" aria-hidden="true"></span>${late}</li>
        ${night ? '<li><span class="nl-swatch nl-d--night" aria-hidden="true"></span>Night — starts at 21:00 or after, or before 04:00</li>' : ''}
        <li><span class="nl-swatch nl-d--rest" aria-hidden="true"></span>RD — rest day</li>
        <li><span class="nl-swatch nl-d--cover" aria-hidden="true"></span>Cover week — its shifts are set later</li>
    </ul>
    <p class="nl-note">${SUNDAY_OVERTIME_WORDS} Who starts on which week is decided later.</p>`;
}

/** How the page's weeks match the printed sheets: beneath the grid, for a reader holding one. */
export const renderSheetNote = () => `<p class="nl-note">The code beside the name matches the printed proposal sheet. On the printed sheets a week is called a <strong>line</strong>,
        and a cover week is marked <strong>SP</strong>.</p>`;

/**
 * The equal tabs choosing whose weeks are drawn in the record, A to Z — and beneath them the days of the week, for when the
 * tabs have stuck and the grid's headings have scrolled away (halfway down 26 rows a time could not be tied to a day).
 * The row is `aria-hidden` (the table already ties each cell to its day) and hidden until newlink-app.js marks the tabs
 * stuck.
 * @param {ReadonlyArray<Proposal>} proposals @param {string} chosen  a proposal id
 */
export function renderWeeksTabs(proposals, chosen) {
    return aToZ(proposals).map(p => `<button type="button" class="nl-tab" data-design="${esc(p.id)}" aria-pressed="${p.id === chosen}">${esc(designName(p))}</button>`).join('')
        + renderDays();
}

/** The days of the week, for the strip that follows the reader down a grid. */
export const renderDays = () => `<div class="nl-tabs-days" aria-hidden="true">${DAYS.map(d => `<span data-day="${esc(d)}">${esc(DAY_SHORT[d])}</span>`).join('')}</div>`;

/**
 * One pack file as a row to press: what it is and how long. The ONE builder, so a file offered anywhere looks, reads
 * and opens the same — in the PDF viewer by its `data-file` (newlink-app.js), and as a real link for a modified click.
 * Its design is said to a screen reader first, because "The proposal sheet" alone does not say whose.
 * @param {PackFile} f @param {string} base
 */
export function fileRow(f, base) {
    return `<li><a class="nl-file" href="${esc(base + f.path)}" data-file="${esc(f.path)}" aria-haspopup="dialog" target="_blank" rel="noopener noreferrer">
        <span class="nl-file-icon" aria-hidden="true">📄</span><span class="nl-file-name"><span class="visually-hidden">${esc(f.design ?? FOR_ALL_THREE)}: </span>${esc(f.label)}</span><span class="nl-file-meta">PDF · ${esc(String(f.pages))} ${f.pages === 1 ? 'page' : 'pages'}</span></a></li>`;
}

/**
 * Some of the pack's files: one list where they are one design's (the guide's own, and the rules), or a group per
 * proposal, A to Z, then what applies to all (the record's). Each OPENS ON THIS PAGE in
 * the app's PDF viewer with a ✕ (pdf-viewer.js, via `data-file`): as a link, an installed app can show the
 * PDF in its own window, where an iPhone has no way back (owner decision). It stays a real link, so a modified
 * click still gives a desktop reader a tab.
 * @param {ReadonlyArray<PackFile>} pack @param {string} base  where docs/links-26/ is served
 */
export function renderPack(pack, base) {
    const designs = aToZ([...new Set(pack.filter(f => f.design).map(f => /** @type {string} */ (f.design)))].map(name => ({ name }))).map(d => d.name);
    const list = (/** @type {PackFile[]} */ files) => `<ul class="nl-files">${files.map(f => fileRow(f, base)).join('')}</ul>`;
    if (designs.length < 2) return `${list([...pack])}<p class="nl-note">The files open on this page, and need a connection.</p>`;
    return [...designs, null].map(d => ({ d, files: pack.filter(f => (f.design ?? null) === d) })).filter(g => g.files.length)
        .map(g => `<h4 class="nl-sub">${esc(g.d ?? FOR_ALL_THREE)}</h4>${list(g.files)}`).join('');
}

/**
 * The one-page comparison, found by its file rather than its place in the list — "Where they differ" offers it only
 * while the pack has it. Null when it has gone.
 * @param {ReadonlyArray<PackFile>} pack
 */
export const glanceFile = (pack) => pack.find(f => f.path.endsWith('at-a-glance.pdf')) ?? null;

/**
 * The one line a screen reader hears when the choice of colleague changes (a polite live region: newlink-app.js). "The
 * six short answers" is the way back's own name (`renderPersonas`), so button and line agree.
 * @param {ReadonlyArray<Persona>} personas @param {string|null} chosen  a persona id, 'all', or null
 */
export function personaStatus(personas, chosen) {
    if (!chosen) return 'Showing the six short answers, below.';
    if (chosen === 'all') return 'Showing all six, with their figures, below.';
    const p = personas.find(x => x.id === chosen);
    return p ? `Showing ${ifYou(p.who).replace(/^If/, 'what it means if')}, with its figures, below.` : '';
}

/** The one line a screen reader hears when a proposal's weeks are shown. @param {Proposal} p */
export const weeksStatus = (p) => `Showing ${designName(p)}’s ${Object.keys(p.patterns).length} weeks, below.`;

/**
 * The weeks card's title, counted from the proposals ("The 26 weeks") — or plain "The weeks" while the three are not
 * the same length.
 * @param {ReadonlyArray<Proposal>} proposals
 */
export function weeksTitle(proposals) {
    const n = new Set(proposals.map(p => Object.keys(p.patterns).length));
    return n.size === 1 ? `The ${[...n][0]} weeks` : 'The weeks';
}

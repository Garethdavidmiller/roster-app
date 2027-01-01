// @ts-check
/**
 * newlink-render.js — every word of HTML on the new link page (newlink.html), as pure functions. newlink-app.js
 * decides WHICH view is on screen. Nothing here reads the DOM, the clock or the network.
 *
 * ── THREE RULES THE PAGE KEEPS ──
 * 1. A GUIDE TO THE CHOSEN ONE, THE RECORD OF THREE. What the new link costs is said as plainly as what it gives,
 *    side by side (`renderChanges`). In the record the three appear A to Z in the same shape, and nothing anywhere
 *    names a recommendation (owner decision: "three evenly").
 * 2. NOT YOUR ROSTER. A proposal's weeks are labelled as a proposal wherever drawn, numbered by week rather than
 *    dated, with a dashed edge no roster wears (newlink.css), so a screenshot cannot be mistaken for a roster.
 * 3. TEACH IN PLACE (CLAUDE.md → "Plain English that TEACHES"). Each figure is a row a colleague can read without
 *    the pack, today beside it for scale, and the summing-up sentence first.
 *
 * No `title` attribute anywhere: an OS tooltip is invisible on a phone. A short form says its long form in a
 * visually hidden span.
 */
import { escapeHtml as esc } from './html-utils.js';
// The shift rules are read, never restated: `isCoverWeek` deliberately ignores Sunday, which a local copy would
// miss.
import { proposalDisplayName, proposalsAtoZ, DAYS, DAY_SHORT, DAY_LONG, isCoverWeek, startMinutes, classifyShift } from './newlink-proposals.js';
import { SUNDAY_OVERTIME_WORDS } from './shift-words.js';
import { linkStarted } from './newlink-config.js';

/**
 * THE WAY TO THE LINKS SELECTOR (owner decision), which draws the new link on DATES. It takes the sheet code as
 * `proposal` (links-selector-core.test.mjs holds the two to one word) and keeps the line this device last chose.
 */
export const SELECTOR_URL = './links-selector.html';
/** @param {Proposal} p */
export const selectorHref = (p) => `${SELECTOR_URL}?proposal=${encodeURIComponent(p.code)}`;

/**
 * A way to the Links Selector, drawn as the pack's file rows are (`fileRow`), with that page's tile and drawer
 * name, so a colleague learns the tool's name as they meet it. `hidden` is said to a screen reader only.
 * @param {string} words @param {string} href @param {string} [hidden]
 */
function selectorRow(words, href, hidden = '') {
    return `<a class="nl-file nl-onward" href="${esc(href)}"><span class="sp-ptile" aria-hidden="true" data-page="selector">🗓️</span><span class="nl-file-name">${esc(words)}${hidden ? `<span class="visually-hidden">: ${esc(hidden)}</span>` : ''}</span><span class="nl-file-meta">Links Selector</span></a>`;
}

/** @typedef {import('./newlink-data.js').Persona} Persona */
/** @typedef {import('./newlink-data.js').Row} Row */
/** @typedef {import('./newlink-data.js').PackFile} PackFile */
/** @typedef {import('./newlink-proposals.js').Proposal} Proposal */

/** Short on screen, whole to a screen reader. @param {string} shown @param {string} said */
const short = (shown, said) => `<span aria-hidden="true">${esc(shown)}</span><span class="visually-hidden">${esc(said)}</span>`;

export const designName = proposalDisplayName;

/** Every list of the three passes through this (rule 1). The figures' columns come A to Z from the generated data. */
export const aToZ = proposalsAtoZ;

/**
 * What a pack file for every design is grouped and announced under, here and in the viewer's kicker
 * (newlink-app.js).
 */
export const FOR_ALL_THREE = 'For all three';

/**
 * A 'YYYY-MM-DD' day as a local-noon Date, or null. `new Date` turns 31 February into 3 March, so the parts must
 * come back as they went in.
 * @param {string|null|undefined} iso
 */
function parseIsoDay(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], 12);
    return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}

/**
 * When the new link starts, with its preposition: "in January 2027" for a month (the day is not known yet, owner
 * decision), or "on 18 January 2027" for a day. Null for anything else, so the page says nothing rather than
 * something untrue.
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
 * The status card's body: when the new link starts, and what it is. `timetable` and `today` are 'YYYY-MM-DD'.
 * @param {{ chosen: Proposal, starts?: string|null, timetable?: string|null, today?: string|null }} o
 */
export function renderStatus({ chosen, starts = null, timetable = null, today = null }) {
    const from = startsWords(starts);
    // THE TENSE FOLLOWS THE DATE. ISO dates compare as strings, and a MONTH ('YYYY-MM') is reached on its first
    // day.
    const reached = (/** @type {string|null} */ iso) => !!(iso && today && today >= iso);
    const timetableLine = reached(timetable) ? 'The new timetable started in December' : 'The new timetable comes first, in December';
    // The two words after the preposition are held together, else at 390px "1" is stranded.
    const held = (/** @type {string} */ words) => esc(words).replace(/^(in|on) (\S+) /, '$1 $2\u00a0');
    const when = from && !reached(starts) ? `<strong>It starts ${held(from)}.</strong> Today’s link carries on until then. ${timetableLine}.` : '';
    // A month whose day is not agreed "starts" through that month; once it is over, all that is known is that no day is set.
    const overdue = !linkStarted(starts, today) && reached(starts) && /** @type {string} */ (today).slice(0, 7) > /** @type {string} */ (starts);
    const began = !from || !reached(starts) ? '' : overdue ? '<strong>The start day is not agreed yet.</strong> Today’s link carries on until it is.'
        : linkStarted(starts, today) ? `<strong>It started ${held(from)}.</strong>` : `<strong>It starts ${held(from)}.</strong> Today’s link carries on until it does.`;
    return `<p class="nl-callout note-box note-box--gold">${when}${began} Nothing on this page changes your roster.</p>
    ${weeksShape(chosen)}`;
}

/**
 * What the new link IS, counted from its rota, then what the two words mean, which every card below uses.
 * @param {Proposal} p
 */
function weeksShape(p) {
    const weeks = Object.values(p.patterns), cover = weeks.filter(isCoverWeek).length;
    const tile = (/** @type {number} */ n, /** @type {string} */ words, cls = '') => `<li class="nl-count${cls}"><b>${n}</b> <span>${words}</span></li>`;
    // "IF A COVER WEEK FALLS BADLY" IS SAID HERE, ONCE (owner decision: "for dummies"), and so is WHAT A LINK IS.
    // The worst place includes the cover week's Sunday worked as overtime, as RULES.md counts every worst case.
    return `<ul class="nl-counts" role="list">${tile(weeks.length, 'weeks in all')}${tile(weeks.length - cover, 'of set shifts')}${tile(cover, 'cover weeks', ' nl-count--cover')}</ul>
    <div class="nl-words"><p class="nl-lead">A <strong>link</strong> is the set of weeks everyone works through in turn: one week each, then on to
        the next, and from the last back to the first.</p>
    <p class="nl-lead">A <strong>cover week</strong> is kept free to cover leave and absence. It has four shifts between Monday and
        Saturday, set nearer the time. “If a cover week falls badly” means those four shifts land in the worst place, and its
        Sunday is worked as overtime too.</p></div>`;
}

/**
 * What changes, today against the new link: better, harder and the same, each change a row read across ("10 → 12").
 * Never one side without the other.
 * @param {{ better: ReadonlyArray<import('./newlink-guide.js').Change>, harder: ReadonlyArray<import('./newlink-guide.js').Change>, same: ReadonlyArray<string>, whyLates: string }}
 *   c
 * @param {string[]} newTimes the shift times today's link has not
 */
export function renderChanges(c, newTimes) {
    const row = (/** @type {import('./newlink-guide.js').Change} */ x) => `<li class="nl-change"><span class="nl-change-what">${esc(x.label)}</span><span class="nl-change-fig"><span class="visually-hidden">today </span><span class="nl-change-was">${figureText(x.today)}</span> <span aria-hidden="true">→</span><span class="visually-hidden">, the new link </span> <b>${figureText(x.now)}</b></span>${x.note ? `<span class="nl-change-note">${esc(x.note)}</span>` : ''}</li>`;
    const side = (/** @type {string} */ kind, /** @type {string} */ id, /** @type {string} */ icon, /** @type {string} */ title, /** @type {string} */ body) => `<section class="nl-side nl-side--${kind}" aria-labelledby="${id}"><h4 class="nl-side-h" id="${id}"><span aria-hidden="true">${icon}</span> ${title}</h4>${body}</section>`;
    const times = newTimes.length ? `<li class="nl-change"><span class="nl-change-what">New shift times to learn</span><span class="nl-change-fig"><b>${newTimes.length}</b></span><span class="nl-times">${newTimes.map(t => `<span class="nl-time">${esc(t.replace('-', '–'))}</span>`).join(' ')}</span></li>` : '';
    return `<p class="nl-gist nl-change-key">Counts are for one year: <span class="nl-change-was">today</span> <span aria-hidden="true">→</span><span class="visually-hidden">, then</span> <b>the new link</b></p>
    <div class="nl-common">${side('gain', 'nlGainsH', '✅', 'What gets better', `<ul class="nl-changes" role="list">${c.better.map(row).join('')}</ul>`)}
    ${side('cost', 'nlCostsH', '➖', 'What gets harder', `<ul class="nl-changes" role="list">${c.harder.map(row).join('')}${times}</ul><p class="nl-why"><strong>Why more lates?</strong> ${esc(c.whyLates)}</p>`)}
    ${side('same', 'nlSameH', '🟰', 'What stays the same', renderList(c.same))}</div>
    <p class="nl-note"><strong>Fatigue warnings</strong> come from the Office of Rail and Road’s good-practice list of tiring
        patterns, and are never a pass or a fail. They leave out the two that every link has: starts before 07:00, and shifts
        that change from one week to the next.</p>`;
}

/** @param {ReadonlyArray<string>} items @param {string} [cls] */
export function renderList(items, cls = 'nl-list') {
    return `<ul class="${cls}">${items.map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
}

/**
 * Where the three differ: for each proposal, A to Z, what it does better than BOTH others and worse
 * (newlink-data.js → DIFFERS) (owner decision).
 *
 * EVENLY (rule 1): every proposal gets the same two panels, so the shape favours none. The LENGTHS are the data's
 * rule's, and the line beneath says what a count of points does NOT mean ("which has the most ticks?" is the
 * hurried reader's first move).
 * @param {{ differs: ReadonlyArray<import('./newlink-data.js').Differ>, rule: string, glance: PackFile|null, base: string }}
 *   o
 *   `glance` the one-page comparison from the pack; none, and the card offers no file
 */
export function renderDiffers({ differs, rule, glance, base }) {
    const slug = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const side = (/** @type {'gain'|'cost'} */ kind, /** @type {ReadonlyArray<string>} */ items) => `<div class="nl-side nl-side--${kind}">
            <h6 class="nl-side-h"><span aria-hidden="true">${kind === 'gain' ? '✅' : '➖'}</span> ${kind === 'gain' ? 'Better' : 'Worse'} than the other two</h6>${renderList(items)}</div>`;
    const one = (/** @type {import('./newlink-data.js').Differ} */ d) => `<section class="nl-differ-one" aria-labelledby="nlDiffer-${slug(d.design)}">
        <h5 class="nl-sub" id="nlDiffer-${slug(d.design)}">${esc(d.design)}</h5>${side('gain', d.better)}${side('cost', d.worse)}
    </section>`;
    const ordered = aToZ(differs.map(d => ({ ...d, name: d.design })));
    return `<div class="nl-differ">${ordered.map(one).join('')}</div>
    <p class="nl-note">${esc(rule)}</p>${glance ? `<ul class="nl-files" role="list">${fileRow(glance, base)}</ul>` : ''}`;
}

/** "…prefer earlies" → "If you prefer earlies". @param {string} who */
export const ifYou = (who) => `If you ${who.replace(/^…/, '')}`;

/**
 * A figure's words, escaped, with each no-break run ("£140 more", "8h 06m") kept as ONE unit that still fits a
 * narrow cell: at 320px or with larger text the run would overflow into the next column. As an inline-block
 * (newlink.css → .nl-nb) it moves whole to its own line, and wraps inside only when that is too narrow.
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

/** The key beneath a table that says "up to" (TEACH IN PLACE: in a folded card it goes unread). @param {Persona} p */
export const figuresKey = (p) => p.rows.some(r => r.cells.some(c => /up to/.test(c.text)))
    ? '<p class="nl-fig-key">“Up to” is when a cover week falls in the worst place.</p>' : '';

/**
 * The "What it means if you…" panel: nothing chosen → the six one-line answers; one → its sentence and figures;
 * 'all' → every one. The sentence always precedes the table.
 * @param {ReadonlyArray<Persona>} personas @param {ReadonlyArray<string>} columns @param {string|null} chosen a
 *   persona id, 'all', or null
 */
export function renderPersonas(personas, columns, chosen) {
    if (!chosen) {
        return `<ul class="nl-gists" role="list">${personas.map(p => `<li><span class="nl-gist-icon" aria-hidden="true">${esc(p.icon)}</span><span><strong>${esc(ifYou(p.who))}.</strong> ${esc(p.gist)}</span></li>`).join('')}</ul>`;
    }
    const shown = chosen === 'all' ? personas : personas.filter(p => p.id === chosen);
    // A way back that says where it goes: nothing on screen says that pressing the chosen tile again does it.
    return shown.map(p => `<section class="nl-persona" aria-labelledby="nl-${p.id}-h">
        <h4 class="nl-persona-h" id="nl-${p.id}-h"><span aria-hidden="true">${esc(p.icon)}</span> ${esc(ifYou(p.who))}</h4>
        <p class="nl-gist">${esc(p.gist)}</p>
        ${renderFigures(p, columns)}
    </section>`).join('') + `<p class="nl-back-row"><button type="button" class="nl-back" data-persona-reset><span aria-hidden="true">←</span> Back to the six short answers</button></p>`;
}

/**
 * The tiles that choose a kind of colleague, plus "Everything".
 * @param {ReadonlyArray<Persona>} personas @param {string|null} chosen
 */
export function renderPersonaChips(personas, chosen) {
    const tile = (/** @type {string} */ id, /** @type {string} */ icon, /** @type {string} */ label) =>
        `<button type="button" class="nl-tile${id === 'all' ? ' nl-tile--all' : ''}" data-persona="${esc(id)}" aria-pressed="${chosen === id}"><span class="nl-tile-icon" aria-hidden="true">${esc(icon)}</span><span class="nl-tile-label">${esc(label)}</span></button>`;
    return personas.map(p => tile(p.id, p.icon, p.chip)).join('') + tile('all', '📊', 'Everything');
}

/**
 * What kind of duty a cell is, by its start, in the app's own classes (CLAUDE.md → Shift types), so it is coloured
 * as the Calendar colours the same shift.
 * @param {string} s 'HH:MM-HH:MM', 'RD' or 'SPARE'
 * @returns {'early'|'late'|'night'|'rest'|'cover'|'unknown'}
 */
export function dutyKind(s) {
    if (s === 'RD') return 'rest';
    if (s === 'SPARE') return 'cover';
    // `classifyShift` calls what it cannot read a night, wrong here, so an unreadable value is asked first.
    if (startMinutes(s) === null) return 'unknown';
    return /** @type {'early'|'late'|'night'} */ (classifyShift(s));
}

/** @param {string} s */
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
 * One proposal's weeks, Sunday to Saturday as the paper rosters run. A cover week is one cell across the week; its
 * Sunday is not contracted, so one written as anything but SPARE keeps its own cell beside it.
 * `winner`: the chosen proposal's id, whose flag says "not on your roster yet" until it has `started`, and then
 * simply the new link, never claiming to BE anybody's roster; or from which day, for a reader whose move is in (`onRosterFrom`). `calendar`: the way to the Links Selector, under the
 * WINNER's weeks only, because that page shows the winner alone. `halves`: the guide's own grid, in two.
 * @param {Proposal} p @param {{ calendar?: boolean, winner?: string|null, started?: boolean, onRosterFrom?: string, halves?: boolean }}
 *   [opts]
 */
export function renderWeeks(p, { calendar = false, winner = null, started = false, onRosterFrom = '', halves = false } = {}) {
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
    const table = (/** @type {string[]} */ some, /** @type {string} */ caption, said = '') => `<table class="nl-weeks"${said && ` aria-label="${esc(said)}"`}>${caption}<colgroup><col class="nl-col-wk"><col span="7"></colgroup>${head}<tbody>${some.map(rowOf).join('')}</tbody></table>`;
    const name = `<caption>${esc(designName(p))} <span class="nl-ref">${esc(p.ref)}</span></caption>`;
    // IN TWO HALVES for the guide: one above the other on a phone, reading as one table; side by side where there
    // is room.
    const mid = Math.ceil(weeks.length / 2);
    const grid = halves ? `<div class="nl-halves">${table(weeks.slice(0, mid), name)}${table(weeks.slice(mid), `<caption class="nl-half-two"><span>Weeks ${weeks[mid]} to ${weeks[weeks.length - 1]}</span></caption>`, `${designName(p)}, weeks ${weeks[mid]} to ${weeks[weeks.length - 1]}`)}</div>` : table(weeks, name);
    return `<p class="nl-flag">${p.id !== winner ? 'A proposal — not your roster' : started ? 'The new link' : onRosterFrom ? `The new link — on your roster from ${esc(onRosterFrom)}` : 'The new link — not on your roster yet'}</p>
    <div class="nl-weeks-wrap" tabindex="0" role="group" aria-label="${esc(designName(p))}’s ${weeks.length} weeks">${grid}</div>${calendar && p.id === winner ? selectorRow('See it as a calendar', selectorHref(p), designName(p)) : ''}`;
}

/**
 * The weeks of the proposals in the record, A to Z, the one shown marked. A phone shows one under its tabs; a wide
 * screen shows them side by side (newlink.css). Each keeps its own flag, so any one cropped still says what it is.
 * @param {ReadonlyArray<Proposal>} proposals @param {string} chosen a proposal id
 *   @param {{ calendar?: boolean, winner?: string|null, started?: boolean }} [opts]
 */
export function renderAllWeeks(proposals, chosen, opts = {}) {
    return `<div class="nl-weeks-all">${aToZ(proposals).map(p => `<div class="nl-weeks-one${p.id === chosen ? ' is-chosen' : ''}" data-weeks="${esc(p.id)}" tabindex="-1">${renderWeeks(p, opts)}</div>`).join('')}</div>`;
}

/**
 * The key ABOVE the weeks, before 26 rows of them. Sunday's being overtime is said here, beside the Sunday shifts.
 * A Night swatch only where a proposal has a night, so the key never explains an unused colour.
 * @param {ReadonlyArray<Proposal>} [proposals] @param {{ started?: boolean, decided?: boolean, own?: number|null }} [o] whether the link has started, whether
 *   everybody's week is decided, and the reader's own
 */
export function renderWeeksKey(proposals = [], { started = false, decided = false, own = null } = {}) {
    const night = proposals.some(p => Object.values(p.patterns).some(r => DAYS.some(d => dutyKind(r[d]) === 'night')));
    const late = night ? 'Late — starts from 11:00 to 20:59' : 'Late — starts at 11:00 or after';
    return `<ul class="nl-key" role="list">
        <li><span class="nl-swatch nl-d--early" aria-hidden="true"></span>Early — starts before 11:00</li>
        <li><span class="nl-swatch nl-d--late" aria-hidden="true"></span>${late}</li>
        ${night ? '<li><span class="nl-swatch nl-d--night" aria-hidden="true"></span>Night — starts at 21:00 or after, or before 04:00</li>' : ''}
        <li><span class="nl-swatch nl-d--rest" aria-hidden="true"></span>RD — rest day</li>
        <li><span class="nl-swatch nl-d--cover" aria-hidden="true"></span>Cover week — its shifts are set later</li>
    </ul>
    <p class="nl-note">${SUNDAY_OVERTIME_WORDS}${started ? '' : own ? ` You start on week ${own}.` : decided ? '' : ' Who starts on which week is decided later.'}</p>`;
}

/** Beneath the grid, for a reader holding a printed sheet. */
export const renderSheetNote = () => `<p class="nl-note">The code beside the name matches the printed proposal sheet. On the printed sheets a week is called a <strong>line</strong>,
        and a cover week is marked <strong>SP</strong>.</p>`;

/**
 * The tabs choosing whose weeks are drawn in the record, A to Z, and beneath them the days of the week, for when
 * the grid's headings have scrolled away. That row is `aria-hidden` (the table already ties each cell to its day)
 * and hidden until newlink-app.js marks the tabs stuck.
 * @param {ReadonlyArray<Proposal>} proposals @param {string} chosen a proposal id
 */
export function renderWeeksTabs(proposals, chosen) {
    return aToZ(proposals).map(p => `<button type="button" class="nl-tab" data-design="${esc(p.id)}" aria-pressed="${p.id === chosen}">${esc(designName(p))}</button>`).join('')
        + renderDays();
}

/** For the strip that follows the reader down a grid. */
export const renderDays = () => `<div class="nl-tabs-days" aria-hidden="true">${DAYS.map(d => `<span data-day="${esc(d)}">${esc(DAY_SHORT[d])}</span>`).join('')}</div>`;

/**
 * One pack file as a row to press. The ONE builder, so a file offered anywhere looks, reads and opens the same: in
 * the PDF viewer by its `data-file` (newlink-app.js), and as a real link for a modified click. Its design is said
 * to a screen reader first: "The proposal sheet" alone does not say whose.
 * @param {PackFile} f @param {string} base
 */
export function fileRow(f, base) {
    return `<li><a class="nl-file" href="${esc(base + f.path)}" data-file="${esc(f.path)}" aria-haspopup="dialog" target="_blank" rel="noopener noreferrer">
        <span class="nl-file-icon" aria-hidden="true">📄</span><span class="nl-file-name"><span class="visually-hidden">${esc(f.design ?? FOR_ALL_THREE)}: </span>${esc(f.label)}</span><span class="nl-file-meta">PDF · ${esc(String(f.pages))} ${f.pages === 1 ? 'page' : 'pages'}</span></a></li>`;
}

/**
 * The film's parts, drawn as the stops on a line: press one to watch from there. The app fills the stops the film has
 * reached (newlink-app.js → wireFilm).
 * @param {ReadonlyArray<{ at: number, label: string, kind?: string }>} parts
 */
export const renderFilmParts = (parts) => parts.map(p => {
    const s = Math.round(p.at), time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    return `<li><button type="button" class="nl-stop${p.kind ? ` nl-stop--${p.kind}` : ''}" data-at="${p.at}"><span class="visually-hidden">Watch from ${time}: </span>${esc(p.label)}</button></li>`;
}).join('');

/**
 * The film's row: it opens the film on its own, to save or share. It plays at the top of the page (newlink-app.js →
 * wireFilm), so it has no `data-file` for the PDF viewer.
 * @param {{ label: string, meta: string, file: string }} film @param {string} base
 */
export const filmRow = (film, base) => `<li><a class="nl-file" href="${esc(base + film.file)}" data-film target="_blank" rel="noopener noreferrer"><span class="nl-file-icon" aria-hidden="true">🎬</span><span class="nl-file-name">${esc(film.label)}</span><span class="nl-file-meta">${esc(film.meta)}</span></a></li>`;

/**
 * Some of the pack's files: one list where they are one design's, or a group per proposal, A to Z, then what
 * applies to all. Each OPENS ON THIS PAGE in the app's PDF viewer: as a link, an installed app can show the PDF in
 * its own window, where an iPhone has no way back (owner decision).
 * @param {ReadonlyArray<PackFile>} pack @param {string} base where the pack is served (newlink-config.js → PACK_BASE)
 * @param {{ label: string, meta: string, file: string }|null} [film] first in one design's own list
 */
export function renderPack(pack, base, film = null) {
    const designs = aToZ([...new Set(pack.filter(f => f.design).map(f => /** @type {string} */ (f.design)))].map(name => ({ name }))).map(d => d.name);
    const list = (/** @type {PackFile[]} */ files, lead = '') => `<ul class="nl-files" role="list">${lead}${files.map(f => fileRow(f, base)).join('')}</ul>`;
    if (designs.length < 2) return `${list([...pack], film ? filmRow(film, base) : '')}<p class="nl-note">${film ? 'The PDFs open on this page, and the film on its own. They all need a connection.' : 'The files open on this page, and need a connection.'}</p>`;
    return [...designs, null].map(d => ({ d, files: pack.filter(f => (f.design ?? null) === d) })).filter(g => g.files.length)
        .map(g => `<h5 class="nl-sub">${esc(g.d ?? FOR_ALL_THREE)}</h5>${list(g.files)}`).join('');
}

/**
 * The one-page comparison, found by its file rather than its place in the list. Null when the pack has not got it.
 * @param {ReadonlyArray<PackFile>} pack
 */
export const glanceFile = (pack) => pack.find(f => f.path.endsWith('at-a-glance.pdf')) ?? null;

/**
 * The one line a screen reader hears when the choice of colleague changes. "The six short answers" is the way
 * back's own name (`renderPersonas`), so button and line agree.
 * @param {ReadonlyArray<Persona>} personas @param {string|null} chosen a persona id, 'all', or null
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
 * The weeks card's title, counted from the proposals, or plain "The weeks" while they differ in length.
 * @param {ReadonlyArray<Proposal>} proposals
 */
export function weeksTitle(proposals) {
    const n = new Set(proposals.map(p => Object.keys(p.patterns).length));
    return n.size === 1 ? `The ${[...n][0]} weeks` : 'The weeks';
}

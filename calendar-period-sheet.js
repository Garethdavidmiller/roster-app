// @ts-check
/**
 * calendar-period-sheet.js — "YOUR PERIOD IN NUMBERS": the hours and the days of each kind on one payslip's dates, the
 * payslip beside it, and the tax year so far (owner). Reached from ONE place, the day panel of a payday or a cut-off on the
 * reader's own calendar, so it adds nothing to the Calendar itself (owner: "without adding clutter").
 *
 * The sums are calendar-period-numbers.js's. This module decides WHAT MAY BE SHOWN and draws it.
 *
 * ── THE KNOWLEDGE RULE IS THE CALENDAR'S (CALENDAR_DATA.md 1, 18) ──
 * · A payslip's dates are read from the Calendar's own store and shown on the Calendar's own verdict for the months they
 *   touch: a total added up from months nobody has checked would be a confident wrong number. Unknown waits, a saved copy
 *   says so, an error offers Try again.
 * · THE TAX YEAR IS ONE MEMBER'S READ OF ITS OWN. A year of months for everybody is far more than a count is worth, so it
 *   asks for this member's records alone, as the leave panel does, and never adds them to the Calendar's store: one
 *   member's rows are not a month (CALENDAR_DATA.md 16). An answer from the device's cache is not an answer.
 * · While the sheet is open it follows the grid behind it. A month read that lands redraws the grid, and the first load
 *   tells nobody else, so the grid's redraw is what this watches.
 *
 * NOT HERE, on purpose: pay (the Pay estimate link has it), a member's name (it is always the reader's own), and an
 * open counter (a new one needs firestore.rules).
 */
import { createLightbox, followLinkOutOf } from './overlay.js';
import { wireSheetDrag } from './sheet-drag.js';
import { SAVED_COPY_WORDS, decideDisplay, monthKey, worstKnowledge, knowledgeOf } from './calendar-data-state.js';
import { refocusDay } from './calendar-day-sheet.js';
import { rosterOverridesCache, ensureOverridesCached, clearFetchedMonth, firstLoadHolds, issueReadTicket, answerStillWanted } from './calendar-overrides.js';
import { hasCalendarAccess, onCalendarAccess } from './calendar-access-state.js';
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
import { winnersByDate, isBeforeMemberStart } from './override-utils.js';
import { formatDayMonth, formatWeekdayDate, formatISO, londonNow } from './date-format.js';
import { getPeriods } from './paycalc-periods.js';
import { taxYearForPeriod } from './paycalc-calc.js';
import {
    KINDS, payslipsAt, periodNumbers, yearNumbers, whenIs, hoursText, hoursSaid, daysText, heroLabel, soFarLine, untimedLine, christmasLine,
} from './calendar-period-numbers.js';

/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {import('./calendar-period-numbers.js').Numbers} Numbers */
/** @typedef {import('./calendar-period-numbers.js').Payslip} Payslip */
/** @typedef {'slip'|'other'|'year'} Tab */
/** @typedef {'render'|'stale'|'loading'|'unavailable'} Display */

/** Each kind's tile: its emoji and its word. @type {Record<import('./calendar-period-numbers.js').Kind, { emoji: string, word: string }>} */
const KIND_TILES = {
    early: { emoji: '☀️', word: 'Early' }, late: { emoji: '🌙', word: 'Late' }, night: { emoji: '🦉', word: 'Night' },
    rdw: { emoji: '💼', word: 'Rest Day Working' }, spare: { emoji: '📋', word: 'Spare' }, other: { emoji: '🏷️', word: 'Other' },
    al: { emoji: '🏖️', word: 'Annual Leave' }, rest: { emoji: '🏠', word: 'Rest' }, sick: { emoji: '🪑', word: 'Absent' },
    unknown: { emoji: '❓', word: 'Unknown' },
};

/** How long the tax year's read may take before it is called unread, as the leave panel's. */
const YEAR_READ_MS = 15_000;

/** The sheet's markup: static, no data. */
const SHEET_HTML = `
    <div id="periodSheet" class="lb-overlay lb-sheet" role="dialog" aria-labelledby="periodSheetTitle" aria-modal="true">
        <div id="periodSheetContent" class="lb-content">
            <button id="periodSheetClose" class="lb-close" type="button" aria-label="Close">✕</button>
            <button id="periodSheetGrab" class="lb-sheet-grab" type="button" tabindex="-1" aria-hidden="true"></button>
            <div class="pn-head">
                <span class="sp-ptile" data-page="calendar" aria-hidden="true">📊</span>
                <h2 class="dialog-title" id="periodSheetTitle">Your Period in Numbers</h2>
                <p class="pn-dates" id="periodSheetDates"></p>
            </div>
            <div class="pn-tabs" id="periodSheetTabs" role="group" aria-label="Which payslip"></div>
            <div class="pn-body" id="periodSheetBody">
                <div id="periodSheetStale" hidden>
                    <span id="periodSheetStaleWords"></span>
                    <button type="button" class="calendar-stale-retry" id="periodSheetStaleRetry" data-retry>Try again</button>
                </div>
                <div class="pn-answer" aria-live="polite" aria-atomic="true">
                    <p class="pn-label" id="periodSheetLabel"></p>
                    <p class="pn-line"><span class="pn-hours" id="periodSheetHours" aria-hidden="true"></span><span class="visually-hidden" id="periodSheetHoursSaid"></span> <span class="pn-across" id="periodSheetAcross"></span></p>
                    <p class="pn-sofar" id="periodSheetSoFar" hidden></p>
                </div>
                <div id="periodSheetFigures">
                <div class="pn-bar" id="periodSheetBar" aria-hidden="true"></div>
                <ul class="pn-counts" role="list" id="periodSheetCounts" aria-label="Days of each kind"></ul>
                <p class="pn-note" id="periodSheetUntimed" hidden></p>
                <p class="pn-note" id="periodSheetChristmas" hidden></p>
                <h3 class="pn-sub" id="periodSheetEach"></h3>
                <div class="pn-tablewrap">
                    <table class="pn-table" aria-labelledby="periodSheetEach">
                        <thead><tr><th scope="col" id="periodSheetCol"></th><th scope="col">Days</th><th scope="col">Hours</th></tr></thead>
                        <tbody id="periodSheetRows"></tbody>
                    </table>
                </div>
                </div>
                <p class="pn-note">A guide only: each shift from start to finish on your calendar, breaks included.</p>
            </div>
            <p class="pn-empty" id="periodSheetEmpty" hidden>You hadn’t started by these dates, so there is nothing to count.</p>
            <p class="pn-failed" id="periodSheetFailed" role="status"></p>
            <button type="button" class="btn-action btn-secondary card-retry-btn" id="periodSheetRetry" data-retry hidden>Try again</button>
            <div class="al-lb-actions pn-foot"><a class="al-lb-link pn-pay" id="periodSheetPay"><span class="sp-tile" aria-hidden="true">💷</span>Pay estimate</a></div>
        </div>
    </div>`;

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** An element with a class and its words. @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text = '') {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.textContent = text;
    return e;
}

/** Say a line, or put it away when there is nothing to say. @param {HTMLElement} p @param {string} words */
function line(p, words) { p.textContent = words; p.hidden = !words; }

/** "Paid 15 Jan". The space inside a date never breaks: a narrow tab at large text was "Paid 15" over "Jan". @param {Date} payday */
const paidOn = payday => `Paid ${whole(formatDayMonth(payday))}`;

/** A date's words held on one line. @param {string} words */
const whole = words => words.replace(/ /g, '\u00a0');

/** "6 – 12 Dec", or "27 Dec – 2 Jan" over a month's end: four weeks at most, so a shared month is one month. @param {Date} a @param {Date} b */
const dates = (a, b) => `${a.getMonth() === b.getMonth() ? a.getDate() : whole(formatDayMonth(a))} – ${whole(formatDayMonth(b))}`;

/** A tax year's dates, its years said: "8 Mar – 12 Dec 2026", "8 Mar 2026 – 6 Mar 2027". @param {Date} a @param {Date} b */
const yearDates = (a, b) => `${whole(formatDayMonth(a))}${a.getFullYear() === b.getFullYear() ? '' : `\u00a0${a.getFullYear()}`} – ${whole(`${formatDayMonth(b)} ${b.getFullYear()}`)}`;

/** The page's one sheet, once built. @type {{ open: () => void, close: () => Promise<void> } | null} */
let sheet = null;

/** What the sheet is about, for this open. @type {{ member: TeamMember, slip: Payslip, other: Payslip|null, year: Payslip[], tab: Tab } | null} */
let about = null;
/** The tax year's read, for this open. @type {{ state: 'loading'|'failed'|'read', records: Map<string, unknown> } | null} */
let year = null;
/** Told when a month this sheet asked for has been read, so the grid behind says it too. @type {(() => void)|undefined} */
let onMonthRead;
/** The day the sheet was opened from, for the focus on closing. @type {HTMLElement|null} */
let cameFrom = null;
/** Months being asked for again after a failure: the old verdict is not said while the answer is out. @type {Set<string>} */
const retrying = new Set();

// ── WHAT IS KNOWN ──

/** The months a payslip's dates touch. @param {Payslip} p @returns {Array<{ y: number, m: number, key: string }>} */
function monthsOf(p) {
    const out = [];
    for (let d = new Date(p.start.getFullYear(), p.start.getMonth(), 1); d <= p.cutoff; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        out.push({ y: d.getFullYear(), m: d.getMonth(), key: monthKey(d.getFullYear(), d.getMonth()) });
    }
    return out;
}

/** The payslip on screen, or null on the tax year. @returns {Payslip|null} */
const shownSlip = () => (about?.tab === 'slip' ? about.slip : about?.tab === 'other' ? about.other : null);

/** What may be shown now. @returns {Display} */
function display() {
    const slip = shownSlip();
    if (!slip) return !year || year.state === 'loading' ? 'loading' : year.state === 'failed' ? 'unavailable' : 'render';
    const keys = monthsOf(slip).map(m => m.key);
    const verdict = decideDisplay(worstKnowledge(keys));
    return verdict === 'unavailable' && keys.some(k => retrying.has(k)) ? 'loading' : verdict;
}

/** Ask for what the open tab needs and does not have. @param {boolean} [failedToo]  a month that failed is asked for again only by a press */
function read(failedToo = true) {
    const slip = shownSlip();
    if (!slip) { if (!year) void readYear(); return; }
    for (const { y, m, key } of monthsOf(slip)) {
        // Asked for again already: joining that read would call it over (it answers at once), and its answer draws whichever tab is open.
        if (firstLoadHolds(y, m) || retrying.has(key)) continue;
        if (knowledgeOf(key) === 'error') { if (!failedToo) continue; retrying.add(key); }   // asked again: waited for, not called failed
        ask(y, m, key);
    }
}

/** Ask for a month: `monthLanded` draws its answer, and its re-ask is over either way. @param {number} y @param {number} m @param {string} key */
function ask(y, m, key) {
    void ensureOverridesCached(y, m, monthLanded).then(() => { if (retrying.delete(key)) draw(); });
}

/** A month this sheet asked for has settled, well or badly. ONE identity: the Calendar keeps its waiters by it. */
function monthLanded() { onMonthRead?.(); draw(); }

/** The member's own records over the tax year's payslips. */
async function readYear() {
    if (!about) return;
    const mine = about;
    /** @type {NonNullable<typeof year>} */
    const attempt = { state: 'loading', records: new Map() };
    year = attempt;
    draw();
    const ticket = issueReadTicket();
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    try {
        const { name } = mine.member;
        const snap = /** @type {{ metadata?: { fromCache?: boolean }, forEach: (fn: (d: { data: () => unknown }) => void) => void }} */ (await Promise.race([
            getDocs(query(collection(db, COLLECTIONS.overrides),
                where('memberName', '==', name),
                where('date', '>=', formatISO(mine.year[0].start)),
                where('date', '<=', formatISO(mine.year[mine.year.length - 1].cutoff)))),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('the tax year took too long')), YEAR_READ_MS); }),
        ]));
        if (snap.metadata?.fromCache) throw new Error('the tax year was answered from this device');
        if (!answerStillWanted(ticket)) return;
        /** @type {unknown[]} */ const rows = [];
        snap.forEach(d => rows.push(d.data()));
        attempt.records = winnersByDate(rows, name);
        attempt.state = 'read';
    } catch (err) {
        console.error('[period sheet] the tax year could not be read:', err);
        attempt.state = 'failed';
    } finally {
        clearTimeout(timer);
    }
    if (year === attempt) draw();
}

/** Try again: the open tab's own read, once more. The button goes while it is out, so the keyboard moves to the tab it is for. */
function retry() {
    const slip = shownSlip();
    /** @type {HTMLElement} */ (document.querySelector('#periodSheet .pn-tabs:not([hidden]) [aria-pressed="true"]') ?? $('periodSheetClose')).focus();
    if (!slip) { year = null; read(); return; }
    for (const { y, m, key } of monthsOf(slip)) {
        if (knowledgeOf(key) === 'authoritative' || firstLoadHolds(y, m)) continue;
        clearFetchedMonth(key);
        retrying.add(key);
        ask(y, m, key);
    }
    draw();
}

// ── WHAT IS DRAWN ──

/**
 * The numbers for the open tab. While they are awaited (`known` false) they are the base roster's alone: drawn as ghosts with
 * nothing to read, in about the room the real ones will take.
 * @param {boolean} known @returns {Numbers}
 */
function numbers(known) {
    const { member, year: slips } = /** @type {NonNullable<typeof about>} */ (about);
    const slip = shownSlip();
    const today = londonNow();
    const drawn = (/** @type {string} */ iso) => rosterOverridesCache.get(`${member.name}|${iso}`);
    if (slip) return periodNumbers({ member, period: slip, today, recordFor: iso => (known ? drawn(iso) : null) });
    // A month the Calendar has checked is counted as the grid draws it, so the year and the payslip beside it never differ.
    const checked = (/** @type {string} */ iso) => knowledgeOf(monthKey(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1)) === 'authoritative';
    return yearNumbers({ member, periods: slips, today, recordFor: iso => (!known ? null : checked(iso) ? drawn(iso) : year?.records.get(iso)) });
}

/** The tabs: two payslips in date order, each by its payday, then the tax year. */
function drawTabs() {
    const { other, slip, year: slips, tab } = /** @type {NonNullable<typeof about>} */ (about);
    /** @type {Array<[Tab, string]>} */
    const tabs = [['slip', paidOn(slip.payday)]];
    if (other) tabs[other.payday < slip.payday ? 'unshift' : 'push'](['other', paidOn(other.payday)]);
    if (slips.length) tabs.push(['year', 'Year to\u00a0Date']);
    const box = $('periodSheetTabs');
    box.hidden = tabs.length < 2;
    if (box.childElementCount !== tabs.length) box.replaceChildren(...tabs.map(() => { const b = el('button', 'pn-tab'); b.setAttribute('type', 'button'); return b; }));
    tabs.forEach(([id, words], i) => {
        const b = /** @type {HTMLElement} */ (box.children[i]);
        b.dataset.tab = id;
        b.textContent = words;
        b.setAttribute('aria-pressed', String(id === tab));
    });
}

/** The head's one quiet line: which dates these are, and when they are or were paid. A comma, for a narrow screen's line end. */
function drawDates() {
    const { year: slips } = /** @type {NonNullable<typeof about>} */ (about);
    const slip = shownSlip();
    $('periodSheetDates').textContent = slip
        ? `${dates(slip.start, slip.cutoff)}, ${whole(`paid ${formatWeekdayDate(slip.payday)}`)}`
        : `${yearDates(slips[0].start, slips[slips.length - 1].cutoff)}, ${slips.length} payslip${slips.length === 1 ? '' : 's'}`;
    /** @type {HTMLAnchorElement} */ ($('periodSheetPay')).href = `./paycalc.html?payday=${formatISO((slip ?? slips[slips.length - 1]).payday)}`;
}

/** The bar and the tiles that are its key: the kinds there were, and no tile for one there was none of. @param {Numbers} n */
function drawKinds({ sum: { kinds } }) {
    const had = KINDS.filter(k => kinds[k]);
    $('periodSheetBar').replaceChildren(...had.map(k => {
        const seg = el('span', `pn-seg pn-k--${k}`);
        seg.style.flexGrow = String(kinds[k]);
        return seg;
    }));
    $('periodSheetCounts').replaceChildren(...had.map(k => {
        const li = el('li', `pn-count pn-k--${k}`);
        const ico = el('span', 'pn-ico', KIND_TILES[k].emoji);
        ico.setAttribute('aria-hidden', 'true');
        li.append(ico, el('b', 'pn-n', String(kinds[k])), ' ', el('span', 'pn-l', KIND_TILES[k].word));
        return li;
    }));
}

/** One row a week, or a payslip. @param {Numbers} n */
function drawRows(n) {
    const { year: slips } = /** @type {NonNullable<typeof about>} */ (about);
    const slip = shownSlip();
    $('periodSheetEach').textContent = slip ? 'Each week, Sunday to Saturday' : 'Each payslip';
    $('periodSheetCol').textContent = slip ? 'Week' : 'Payslip';
    $('periodSheetRows').replaceChildren(...n.parts.map((part, i) => {
        const tr = document.createElement('tr');
        const th = el('th', '');
        th.setAttribute('scope', 'row');
        th.append(el('span', 'pn-when', slip ? dates(part.start, part.end) : paidOn(slips[i].payday)));
        if (part.now) th.append(' ', el('span', 'pn-now', slip ? 'This week' : 'Under way'));
        const { timedDays, mins, untimed } = part.sum;
        // A Spare week is not "0 days, 0h": those days may well have been worked, and the note says why they are not here.
        const none = !timedDays && Object.keys(untimed).length > 0;
        tr.append(th, el('td', '', none ? '–' : String(timedDays)), el('td', '', none ? 'No times' : hoursText(mins)));
        return tr;
    }));
}

/** Draw the open tab as far as it is known. */
function draw() {
    if (!about) return;
    const shown = display();
    const known = shown === 'render' || shown === 'stale';
    const n = numbers(known);
    const empty = !n.sum.days;
    drawTabs();
    drawDates();
    const failed = shown === 'unavailable';
    $('periodSheetRetry').hidden = !failed;
    $('periodSheetFailed').textContent = failed ? 'Couldn’t load your leave, absences and shift changes, so nothing is added up. Check your connection.' : '';
    $('periodSheetEmpty').hidden = failed || !empty;
    const body = $('periodSheetBody');
    body.hidden = failed || empty;
    body.classList.toggle('is-waiting', !known);
    body.setAttribute('aria-busy', String(!known));
    $('periodSheetFigures').setAttribute('aria-hidden', String(!known));
    // "Couldn't check" is false while the check is still out: the Calendar's first load, or this sheet's own Try again.
    const checking = shown === 'stale' && monthsOf(/** @type {Payslip} */ (shownSlip())).some(({ y, m, key }) => retrying.has(key) || firstLoadHolds(y, m));
    $('periodSheetStale').hidden = shown !== 'stale';
    $('periodSheetStale').className = checking ? 'calendar-snapshot-note' : 'calendar-stale-note';
    $('periodSheetStaleWords').textContent = checking ? 'Saved copy — checking for changes…' : SAVED_COPY_WORDS;
    $('periodSheetStaleRetry').hidden = checking;
    if (body.hidden) return;
    const { sum, when, soFar } = n;
    $('periodSheetLabel').textContent = known ? heroLabel(when) : 'Adding up your days…';
    $('periodSheetHours').textContent = hoursText(sum.mins);
    $('periodSheetHoursSaid').textContent = known ? hoursSaid(sum.mins) : '';
    $('periodSheetAcross').textContent = !known ? '' : sum.timedDays ? `over ${daysText(sum.timedDays)}` : 'no shifts with times';
    line($('periodSheetSoFar'), known ? soFarLine(soFar) : '');
    line($('periodSheetUntimed'), untimedLine(sum));
    line($('periodSheetChristmas'), christmasLine(sum));
    drawKinds(n);
    drawRows(n);
}

// ── THE SHEET ──

/** The page's sheet: built and wired the first time it is asked for, the same object after. */
function periodSheet() {
    if (sheet) return sheet;
    document.body.insertAdjacentHTML('beforeend', SHEET_HTML);
    const overlay = $('periodSheet'), content = $('periodSheetContent');
    /** Follows the grid behind while the sheet is up. @type {MutationObserver|null} */
    let watch = null;
    const lb = createLightbox({
        overlay, content,
        closeBtn: $('periodSheetClose'),
        onOpen: () => {
            const grid = document.getElementById('calendarDisplay');
            if (!grid) return;
            watch = new MutationObserver(() => { read(false); draw(); });
            watch.observe(grid, { childList: true });
        },
        onClose: () => { watch?.disconnect(); watch = null; about = null; year = null; retrying.clear(); refocusDay(cameFrom); cameFrom = null; },
    });
    wireSheetDrag({ handle: $('periodSheetGrab'), panel: content, close: lb.close });
    $('periodSheetTabs').addEventListener('click', e => {
        const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.pn-tab'));
        if (!b || !about || b.dataset.tab === about.tab) return;
        about.tab = /** @type {Tab} */ (b.dataset.tab);
        read();
        draw();
    });
    content.addEventListener('click', e => {
        if (/** @type {Element} */ (e.target).closest('[data-retry]')) { retry(); return; }
        followLinkOutOf(lb, e);
    });
    onCalendarAccess(({ open }) => { if (!open) void lb.close(); });
    sheet = { open: lb.open, close: lb.close };
    return sheet;
}

/** Had these dates all gone by before the member started? @param {TeamMember} member @param {{ cutoff: Date }} p */
const beforeTheyStarted = (member, p) => isBeforeMemberStart(member, p.cutoff);

/** The payslips of a payslip's tax year up to it, less any wholly before the member started. @param {TeamMember} member @param {Payslip} slip */
function yearTo(member, slip) {
    const all = getPeriods();
    const at = all.find(p => formatISO(p.cutoff) === formatISO(slip.cutoff));
    if (!at) return [];
    const ty = taxYearForPeriod(at);
    return all.filter(p => p.num <= at.num && taxYearForPeriod(p) === ty && !beforeTheyStarted(member, p));
}

/**
 * Open the sheet on the payslip paid on `payday`.
 * @param {{ payday: string, member: TeamMember, onMonthRead?: () => void }} args `payday` ISO; `member` the reader's own row
 */
export function openPeriodSheet({ payday, member, onMonthRead: told }) {
    const slips = payslipsAt(payday);
    // Access may have gone, or another day been opened, while this file was fetched.
    if (!slips || !hasCalendarAccess() || document.querySelector('.lb-overlay.open')) return;
    const { slip, before, after } = slips;
    // The payslip beside it is the one TOWARDS TODAY: after a payslip whose dates have ended comes the next, so last week's
    // payday leads to the days being worked now; the one those days belong to is set beside the last that was paid.
    const other = whenIs(slip.start, slip.cutoff, londonNow()) === 'past' ? after : before;
    about = { member, slip, other: other && !beforeTheyStarted(member, other) ? other : null, year: yearTo(member, slip), tab: 'slip' };
    year = null;
    onMonthRead = told;
    cameFrom = /** @type {HTMLElement|null} */ (document.activeElement?.closest('.calendar-day') ?? null);
    const lb = periodSheet();
    read();
    draw();
    lb.open();
}

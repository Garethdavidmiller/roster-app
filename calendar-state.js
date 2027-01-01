// @ts-check
/**
 * calendar-state.js — which month the Calendar is showing, and when that moves by itself.
 *
 * Owns: the month on screen; the month arithmetic (`addMonths`); the month a load opens on (a `?date=` link first,
 * else a stored month still inside BROWSED_MONTH_KEPT_MS, ahead of today's or behind it, else today's); and
 * `watchLocalDate`, which moves the month when the date turns or the page is back after more than that half hour. A
 * reload and a resume keep a month by the same rule.
 * Does NOT own: drawing, or Team View's week (calendar-team-view.js, which follows the same rule from what
 * `watchLocalDate` hands it).
 */

import { CONFIG, linkableDate } from './roster-data.js';
import { msToNewDay, londonNow } from './date-format.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { VIEWED_MONTH_AT as VIEWED_AT } from './storage-keys.js';

// The month is 0-indexed. Only this module reads or writes these two, so they are not in storage-keys.js.
const VIEWED_MONTH = 'myb_roster_month';
const VIEWED_YEAR  = 'myb_roster_year';

/**
 * How long a stored month is kept once the member stops looking at it (owner decision). Opening the roster is for
 * today's month; a kept month is only for coming straight back, after the phone reloaded the app or a quick trip to
 * another page.
 */
export const BROWSED_MONTH_KEPT_MS = 30 * 60 * 1000;

/**
 * What `watchLocalDate` hands its listener: the date it last saw, the date now, and whether the page is back after
 * longer than BROWSED_MONTH_KEPT_MS out of sight.
 * @typedef {{ was: Date, now: Date, away: boolean }} DateChange
 */

/** @type {number} */
let _month = londonNow().getMonth();
/** @type {number} */
let _year  = londonNow().getFullYear();
/** The date the page's link named, or null. @type {Date|null} */
let _linkedDate = null;

// The month to open on. AHEAD OF TODAY OR BEHIND IT, ALIKE (owner decision): the half hour already keeps a planning
// trip from opening the next shift on the wrong month, and refusing future months would make a reload and a resume
// disagree.
(function restoreViewedMonth() {
    // A LINK THAT NAMES A DATE WINS (the Pay Calculator's "View on your calendar", Admin's Calendar pill), in Team View
    // too (`getLinkedDate`). Honoured ONCE: taken off the address, so a reload opens where the member has navigated
    // since.
    const loc = /** @type {any} */ (globalThis).location;
    const asked = loc ? new URLSearchParams(loc.search).get('date') : null;
    if (asked) {
        try { const u = new URL(loc.href); u.searchParams.delete('date'); history.replaceState(history.state, '', u); } catch { /* address left as it is */ }
        if (linkableDate(asked)) {
            const [y, m, d] = asked.split('-').map(Number);
            _month = m - 1; _year = y; _linkedDate = new Date(y, m - 1, d);
            return;
        }
    }
    // No stored time (an older install), or a time AHEAD of the clock, is not trusted: today is the safe answer.
    const age = Date.now() - parseInt(lsGet(VIEWED_AT) ?? '', 10);
    if (!(age >= 0 && age <= BROWSED_MONTH_KEPT_MS)) return;
    const m = parseInt(lsGet(VIEWED_MONTH) ?? '', 10);
    const y = parseInt(lsGet(VIEWED_YEAR)  ?? '', 10);
    if (!isNaN(m) && !isNaN(y) && y >= CONFIG.MIN_YEAR && y <= CONFIG.MAX_YEAR && m >= 0 && m <= 11) { _month = m; _year = y; }
})();

export function getDisplayMonth() { return _month; }
export function getDisplayYear()  { return _year;  }
/** The date the page's link named, for the week a restored Team View opens on; null without one. */
export function getLinkedDate()   { return _linkedDate; }
/** @param {number} m */
export function setDisplayMonth(m) { _month = m; }
/** @param {number} y */
export function setDisplayYear(y)  { _year  = y; }

/**
 * A sign-in granted IN PLACE, with no reload to choose the month again: where the sign-in forgot the stored one (`saveSession`: somebody this device was not
 * holding), the month this page loaded with was the LAST person's, so it goes back to today's. A link's own date stands.
 */
export function rebaseMonthOnSignIn() {
    if (_linkedDate || lsGet(VIEWED_AT) !== null) return;
    const today = londonNow();
    _month = today.getMonth(); _year = today.getFullYear();
}

/**
 * Move the display by `delta` months. No DOM side-effect: the page's changeMonth() handles those.
 * @param {number} delta
 */
export function changeDisplay(delta) {
    ({ month: _month, year: _year } = addMonths(_month, _year, delta));
}

/**
 * Add `delta` months, rolling the year over and clamping to CONFIG.MIN_YEAR..MAX_YEAR. The one copy of that
 * arithmetic, shared with calendar-swipe's adjacent panels, so the clamps cannot diverge.
 * @param {number} month 0-indexed
 * @param {number} year
 * @param {number} delta
 * @returns {{ month: number, year: number }}
 */
export function addMonths(month, year, delta) {
    let m = month + delta;
    let y = year;
    while (m > 11) { m -= 12; y++; }
    while (m < 0)  { m += 12; y--; }
    if (y > CONFIG.MAX_YEAR) { y = CONFIG.MAX_YEAR; m = 11; }
    if (y < CONFIG.MIN_YEAR) { y = CONFIG.MIN_YEAR; m = 0;  }
    return { month: m, year: y };
}

/**
 * Call `onChange` when the device's LOCAL date has moved on, on a resume and at each local midnight while the page
 * stays open. Every "Today" is read at render time and nothing re-renders on its own, so an installed app resumed
 * the next morning would highlight yesterday. Only when the DATE changed: an ordinary resume costs no render.
 *
 * A display on the month the old date fell in is moved to the new date's month FIRST, so the repaint draws today. A
 * month the member had browsed to stays, unless they were AWAY longer than BROWSED_MONTH_KEPT_MS (owner decision):
 * an app left in memory is not reloaded when reopened, so without this the half-hour rule would hold only when the
 * phone happened to have closed it.
 *
 * TEAM VIEW's week keeps the same rule: it answers from what `onChange` is handed (`weekAfterDateChange`,
 * calendar-team-week.js), and `offToday` says when that week is not this week, so a long absence repaints it
 * although the month behind is today's.
 * @param {(change: DateChange) => void} onChange
 * @param {{ doc?: Document, now?: () => Date, setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout, offToday?: () => boolean }}
 *   [env]
 *   test seams, and `offToday`
 * @returns {() => void} stop watching
 */
export function watchLocalDate(onChange, env = {}) {
    const doc = env.doc ?? document;
    const at = env.now ?? (() => new Date()), now = () => londonNow(at());   // the moment, for how long; London's, for which day
    const offToday = env.offToday ?? (() => false);
    const setTimer = env.setTimer ?? setTimeout;
    const clearTimer = env.clearTimer ?? clearTimeout;
    const dayOf = (/** @type {Date} */ d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    let lastDate = now();
    let last = dayOf(lastDate);
    /** When the page went out of sight; null while it is on screen. @type {number|null} */
    let hiddenAt = null;
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer;
    /** @param {boolean} [away] back after longer than BROWSED_MONTH_KEPT_MS out of sight */
    const check = (away = false) => {
        const date = now();
        const today = dayOf(date);
        const onToday = _month === date.getMonth() && _year === date.getFullYear() && !offToday();
        if (today === last && (onToday || !away)) return;
        const was = lastDate;
        if (away || (_month === was.getMonth() && _year === was.getFullYear())) { _month = date.getMonth(); _year = date.getFullYear(); }
        last = today;
        lastDate = date;
        try { onChange({ was, now: date, away }); } catch (e) { console.error('[Calendar] date-change repaint failed', e); }
    };
    // Re-armed from every check: a backgrounded tab's timer is throttled or frozen.
    const arm = () => {
        clearTimer(timer);
        timer = setTimer(() => { check(); arm(); }, msToNewDay(at()));
    };
    const onVisibility = () => {
        if (doc.visibilityState === 'hidden') { hiddenAt ??= at().getTime(); return; }
        if (doc.visibilityState !== 'visible') return;
        const away = hiddenAt !== null && at().getTime() - hiddenAt > BROWSED_MONTH_KEPT_MS;
        hiddenAt = null;
        check(away); arm();
    };
    doc.addEventListener('visibilitychange', onVisibility);
    arm();
    return () => { clearTimer(timer); doc.removeEventListener('visibilitychange', onVisibility); };
}

/**
 * Persist the display position after each render, so the member returns to a month they moved to.
 *
 * The CURRENT month is cleared, not stored: once it ended, a stored "this month" could not be told from a month
 * browsed back to, and the Calendar would open on November all December.
 * Only a page somebody can see stores anything: a background copy still redraws when the date turns or a read
 * lands, and would keep its month, and its time, fresh for the next launch.
 */
export function persistViewedMonth() {
    if (/** @type {{ document?: Document }} */ (globalThis).document?.visibilityState === 'hidden') return;
    const today = londonNow();
    if (_month === today.getMonth() && _year === today.getFullYear()) {
        lsDel(VIEWED_MONTH);
        lsDel(VIEWED_YEAR);
        lsDel(VIEWED_AT);
        return;
    }
    lsSet(VIEWED_MONTH, _month);
    lsSet(VIEWED_YEAR,  _year);
    lsSet(VIEWED_AT,    Date.now());
}

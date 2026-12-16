// @ts-check
/**
 * admin-booked-periods.js — THE RECORDED-DATES LIST, AND WHICH YEAR OF IT YOU ARE LOOKING AT: the "Recorded
 * Annual Leave dates" and "Recorded absence dates" sub-cards on admin.html, one renderer with an injected
 * config. Out of the coordinator because choosing a year has precedence in it, which must be testable without
 * a DOM.
 *
 * ── EVERY DATE APPEARS IN THE YEAR IT FALLS IN, EXACTLY ONCE (owner decision) ── A booking Mon 28 Dec → Fri
 * 1 Jan is SPLIT at the year end: leave is counted, capped and asked about PER YEAR, so filed under its start
 * year, 1 January would be missing from the year it belongs to. No total is printed here: the banner above
 * owns the figures, this the dates. ONE KIND OF DAY IS FILED APART FROM ITS ALLOWANCE: a January day moved to
 * the previous year's allowance (leave-year.js) stays under its own year while the banner counts it the year
 * before; the row names the year it comes from, and that year's list ends with a line naming the days it
 * lends.
 *
 * `bookedYears` and `pickBookedYear` are the whole decision. Showing a year with nothing in it reads as "no
 * leave recorded", so `pickBookedYear` only ever returns a year IN its list, or null.
 *
 * The two-tap ✕ (two-tap.js) and the feedback fade (feedback-line.js) are shared modules; their headers carry
 * their reasoning.
 */

import { carriedFrom } from './leave-year.js';
import { computePeriodDeleteIds, withOutrankedManualCopies } from './override-utils.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { namedDays } from './admin-period-dates.js';
import { twoTap, disarmConfirm, focusStillWith } from './two-tap.js';

/**
 * What a row's ✕ deletes, and the line that says so. The records are `computePeriodDeleteIds`' — less leave
 * STORED ON CHRISTMAS DAY OR BOXING DAY unless this is the Christmas row (it has its own ✕). The line counts
 * the days the row LISTED and names the uncounted days of the same type it takes too (free leave on a rest
 * day, a Sunday's).
 * …AND THE OLDER COPIES THOSE RECORDS OUTRANK GO WITH THEM (`withOutrankedManualCopies`), as in every Admin
 * delete: left behind, a copy resurfaces as the day's value. The line names their days.
 * …AND A SUNDAY THE BOOKING SET AS A REST DAY IS SAID TO BE BACK: its correction goes too, so the rostered
 * shift shows again.
 * THE CHRISTMAS ROW'S LINE NAMES THE DAYS, NOT A COUNT: that row says "Not counted", so "Deleted 2 days of Annual
 * Leave" read as two days back on the allowance. It says what its ✕'s name says — the leave recorded on Christmas
 * Day and Boxing Day (owner's call as recommended, Admin audit 16 Dec 2026).
 * @param {{ overrides: any[], type: string, memberName: string, start: string, end: string,
 *           isRestGap: (d: string) => boolean, listedCount?: number }} args
 * @returns {{ ids: string[], said: string }}
 */
export function periodDelete({ overrides, type, memberName, start, end, isRestGap, listedCount }) {
    const christmasRow = isChristmasClosureDate(start) && isChristmasClosureDate(end);
    const byId = new Map(overrides.map(o => [o.id, o]));
    const own = computePeriodDeleteIds(overrides, { type, memberName, start, end, isRestGap }).filter(id => {
        const o = byId.get(id);
        return christmasRow || !(o?.type === type && isChristmasClosureDate(o.date));
    });
    const ids = [...withOutrankedManualCopies(overrides, own)];
    /** The records behind some ids, each day once, in date order. @param {string[]} list @param {(o: any) => boolean} which */
    const datesOf = (list, which) => [...new Set(list.map(id => byId.get(id)).filter(o => o && which(o)).map(o => o.date))].sort();
    const days = datesOf(own, o => o.type === type).length;
    const listed = listedCount ?? days;
    const more = days - listed;
    const older = ids.filter(id => !own.includes(id));
    const olderOn = datesOf(older, () => true);
    const sundays = datesOf(own, o => o.type === 'correction');
    // The booking receipt's own words, so a delete undoes what "Recorded 5 days of Annual Leave" said
    // (whole-app review, 24 Nov 2026); an absence keeps the Absence card's "absence day".
    const what = type === 'annual_leave' ? `day${listed !== 1 ? 's' : ''} of Annual Leave` : `absence day${listed !== 1 ? 's' : ''}`;
    const one = sundays.length === 1;
    const xmasDays = christmasRow
        ? datesOf(own, o => o.type === type).map(d => (d.slice(5) === '12-25' ? 'Christmas Day' : 'Boxing Day')).join(' and ') : '';
    return { ids, said: (xmasDays ? `✓ Deleted the ${type === 'annual_leave' ? 'leave' : 'absence'} recorded on ${xmasDays} for ${memberName}`
        : `✓ Deleted ${listed} ${what} for ${memberName}`
        + (more > 0 ? `, and ${more} more day${more === 1 ? ' that was' : 's that were'} not counted` : ''))
        + (older.length ? `, and ${older.length === 1 ? 'an earlier entry' : `${older.length} earlier entries`} for ${namedDays(olderOn)}` : '')
        + (sundays.length ? `. ${namedDays(sundays)}, set as ${one ? 'a rest day' : 'rest days'} for this `
            + `${type === 'annual_leave' ? 'leave' : 'absence'}, ${one ? 'is' : 'are'} back on the roster.` : '') };
}

/**
 * Split merged periods at every year end. Each segment's `count` is recomputed from `dateList` (a period
 * bridges unbooked rest days), and its `start`/`end` are always booked dates. A period not spanning a year
 * end is returned as it came.
 * @param {{ start: string, end: string, count: number }[]} periods
 * @param {string[]} dateList  the sorted booked ISO dates the periods were merged from
 * @returns {{ start: string, end: string, count: number, splitFrom?: string, splitTo?: string }[]}
 *   `splitFrom`/`splitTo` carry the parent booking's start and end on every segment that is NOT the
 *   whole booking, so a renderer can say a lone 1 Jan continues from 28 Dec.
 */
export function splitAtYearEnd(periods, dateList) {
    const dates = Array.isArray(dateList) ? dateList : [];
    /** @type {{ start: string, end: string, count: number, splitFrom?: string, splitTo?: string }[]} */
    const out = [];
    for (const p of periods || []) {
        if (!p || typeof p.start !== 'string' || typeof p.end !== 'string') continue;
        const inRange = dates.filter(d => d >= p.start && d <= p.end);
        if (p.start.slice(0, 4) === p.end.slice(0, 4) || inRange.length === 0) { out.push(p); continue; }
        // Walk the booked dates and cut wherever the year changes.
        let segStart = inRange[0];
        let prev = inRange[0];
        let n = 1;
        for (let i = 1; i < inRange.length; i++) {
            const d = inRange[i];
            if (d.slice(0, 4) !== prev.slice(0, 4)) {
                out.push({ start: segStart, end: prev, count: n, splitFrom: p.start, splitTo: p.end });
                segStart = d; n = 0;
            }
            prev = d; n++;
        }
        out.push({ start: segStart, end: prev, count: n, splitFrom: p.start, splitTo: p.end });
    }
    return out;
}

/**
 * The years this member has bookings in, ascending.
 *
 * Keyed on each segment's START — which, after `splitAtYearEnd`, is also every date's own year:
 * no segment crosses a year end, so the set of start years IS the set of years with leave in them.
 *
 * @param {{ start: string }[]} periods  year-bounded segments, each with an ISO `start`
 * @returns {string[]} four-digit years, ascending, no duplicates
 */
export function bookedYears(periods) {
    const seen = new Set();
    for (const p of periods || []) {
        if (p && typeof p.start === 'string' && p.start.length >= 4) seen.add(p.start.slice(0, 4));
    }
    return [...seen].sort();
}

/**
 * Which year the list shows — the precedence is the point:
 *   1. `pinned` — the reader tapped a year chip; explicit outranks inferred (the caller drops it on a member
 *      change).
 *   2. `preferred` — the year the rest of the card is about (the AL banner's, following the date picker).
 *   3. the most recent year with data — for a member whose bookings are all past.
 * Only ever a year in `years`: anything else renders an empty list, which reads as "nothing booked".
 * @param {{ pinned?: string|null, preferred?: string|null, years: string[] }} o
 * @returns {string|null} a year present in `years`, or null if there are none
 */
export function pickBookedYear({ pinned, preferred, years }) {
    const has = /** @param {unknown} y */ y => typeof y === 'string' && years.includes(y);
    if (has(pinned))    return /** @type {string} */ (pinned);
    if (has(preferred)) return /** @type {string} */ (preferred);
    return years.length ? years[years.length - 1] : null;
}


/**
 * Build the renderer. Every handle is INJECTED; its imports (leave-year.js, override-utils.js,
 * christmas-leave.js) reach no DOM or Firebase, so all of it is tested in Node.
 * @param {{
 *   doc: Document,
 *   getEntries: (memberName: string, type: string) => any[],
 *   hasAuthority: (memberName: string) => boolean,
 *   memberFor: (name: string) => any,
 *   isSunday: (iso: string) => boolean,
 *   mergePeriods: (dates: string[], isRestGap: (d: string) => boolean, addDay: (d: string) => string) => any[],
 *   isRestGap: (iso: string, memberObj: any, ovByDate?: Map<string, any>|null) => boolean,
 *   addDays: (iso: string, n: number) => string,
 *   monthAbb: string[],
 *   memberDateMap?: (name: string) => Map<string, any>,
 *   fmtDate: (iso: string) => string,
 *   fmtRange: (start: string, end: string) => string,
 *   onDelete: (type: string, memberName: string, start: string, end: string, feedbackEl: any, btn: any,
 *              listedCount: number, ask: { resume: ((atPress: any) => void), atPress?: any }) => (void | 'asked' | Promise<void | 'asked'>),
 *   onRendered?: (boxId: string) => void,
 * }} deps
 */
export function createBookedPeriods(deps) {
    /** Pinned year per box id — an explicit tap, cleared when the member changes. @type {Record<string,string|null>} */
    const pinned = {};

    /** Forget every pinned choice. The caller does this on a member change: a year the LAST person
     *  had bookings in is not a choice the reader made about THIS one. */
    function resetPinned() { for (const k of Object.keys(pinned)) delete pinned[k]; }

    /**
     * `consumes` (optional, per list): whether a recorded date counts. The AL card passes
     * `consumesEntitlement`, so list and banner share one rule; the absence card passes none.
     * `listed` (optional): which dates are SHOWN where that differs — a Spare day past its week's four is
     * listed while the pill counts only what is charged (owner, 21 Nov 2026).
     * @param {{ type: string, memberName: string, boxId: string, bodyId: string,
     *           consumes?: (memberObj: any, dateStr: string, ovByDate: Map<string, any>|null) => boolean,
     *           listed?: (memberObj: any, dateStr: string, ovByDate: Map<string, any>|null) => boolean,
     *           countFn: (n: number) => string, countClass: string, feedbackId: string,
     *           preferredYear?: string|null, christmas?: Record<string, string[]>,
     *           christmasFor?: (year: string) => string[] }} cfg
     */
    function render(cfg) {
        const { type, memberName, boxId, bodyId, countFn, countClass, feedbackId } = cfg;
        const box  = deps.doc.getElementById(boxId);
        const body = deps.doc.getElementById(bodyId);
        if (!box || !body) return;
        const hide = () => { /** @type {HTMLElement} */ (box).hidden = true; };

        if (!memberName) return hide();
        // NOT READ IS NOT NOTHING BOOKED. An unread member also falls through the empty
        // exits below, so on that path this changes no pixel — but a CAPPED all-staff read leaves
        // some of their rows in the cache and would present a partial history as the whole of it.
        if (!deps.hasAuthority(memberName)) return hide();

        // CHRISTMAS LEAVE (owner, 5 Nov 2026) — year → the member's Christmas leave dates, which the owner
        // asked to be RECORDED here. Derived from the roster, never stored, never counted (christmas-leave.js
        // → christmasLeaveByYear), so it is a row of its own and a year it falls in is a year with something
        // to show even when nothing else was booked.
        //
        // A YEAR ALREADY ON SCREEN SHOWS ITS CHRISTMAS. `christmas` stops at this calendar year, so that no
        // LATER year grows a chip from Christmas alone. But a later year on screen anyway — it has bookings,
        // or the reader asked for it (a chip, or the Calendar's "Leave dates" link from 25 Dec 2027, which
        // pins it) — must show the Christmas row the Calendar shows, and a link to a year holding only
        // Christmas must not fall back to another year. `christmasFor` answers for exactly those years and no
        // others.
        const xmas = { ...(cfg.christmas || {}) };
        const addXmas = (/** @type {string|null|undefined} */ y) => {
            if (!cfg.christmasFor || !y || !/^\d{4}$/.test(y) || y in xmas) return;
            const dates = cfg.christmasFor(y);
            if (dates.length) xmas[y] = dates;
        };
        addXmas(pinned[boxId]);
        const hasXmas = Object.keys(xmas).length > 0;
        const entries = deps.getEntries(memberName, type);
        if (!entries.length && !hasXmas) return hide();

        const memberObj = deps.memberFor(memberName);
        // WHAT THE LIST COUNTS MUST BE WHAT THE ENTITLEMENT COUNTS: filtering only Sundays would list AL on
        // rest days the banner ignores (chips summing to 33 against "32 of 32" — owner report).
        // `cfg.consumes` is the entitlement rule INJECTED, so they cannot drift; the absence list has no
        // entitlement, so passes none.
        // The map is built ONCE per render: `consumesEntitlement` reads `replacedType` from it (else a
        // swapped-in day reads as rest), and the MERGE reads it too (a WORKED rest day splits two runs). The
        // ✕'s reach does not: it walks out over the rest days the booking spanned.
        const ovByDate  = deps.memberDateMap ? deps.memberDateMap(memberName) : null;
        const shows     = cfg.listed ?? cfg.consumes;
        const dateList  = [...new Set(entries.map(e => e.date))]
            .filter(d => !deps.isSunday(d))
            .filter(d => !shows || shows(memberObj, d, ovByDate))
            .sort();
        // What each period's pill COUNTS, when that is fewer than it lists — a Spare week's fifth and
        // sixth days (owner, 21 Nov 2026). Null when everything listed is counted, as before.
        const charged = cfg.listed && cfg.consumes
            ? new Set(dateList.filter(d => /** @type {any} */ (cfg.consumes)(memberObj, d, ovByDate))) : null;
        if (!dateList.length && !hasXmas) return hide();
        const periods = dateList.length ? deps.mergePeriods(dateList,
            d => deps.isRestGap(d, memberObj, ovByDate), d => deps.addDays(d, 1)) : [];

        // A ROW'S ✕ ALSO TAKES THE UNCOUNTED LEAVE AT ITS EDGES. Leave on a rest day costs nothing, so it is
        // not listed — and the ✕ deletes from its first listed date to its last, which removes such a day
        // INSIDE a period but would leave one at either END (a Mon–Thu booking plus the Friday and Saturday
        // rest days, deleted as "4 AL days", keeping 🏖️ on the Friday and Saturday with no row left to
        // remove them from). The reach walks out through rest days only, and stops at a Sunday and at the
        // year end, so a delete never widens past the week or the year its row is in — and at Christmas Day
        // and Boxing Day, whose stored leave is the Christmas row's to delete (`periodDelete`).
        const counted   = new Set(dateList);
        const uncounted = new Set(entries.map(e => e.date).filter(d => !counted.has(d)));
        const reach = (/** @param {string} edge @param {number} dir */ (edge, dir) => {
            let out = edge;
            for (let d = deps.addDays(edge, dir), i = 0; i < 6 && d.slice(0, 4) === edge.slice(0, 4)
                // NO DATE MAP, ON PURPOSE — the merge's call has one, this does not (the map's comment above): the
                // reach walks out over the rest days the booking spanned, as rostered. Do not "fix" it by adding one.
                && !deps.isSunday(d) && !isChristmasClosureDate(d) && deps.isRestGap(d, memberObj); d = deps.addDays(d, dir), i++) {
                if (uncounted.has(d)) out = d;
            }
            return out;
        });
        /** Which counted dates come out of ANOTHER year's allowance — a January day moved back. */
        const winnerOn = new Map(entries.map(e => [e.date, e]));
        const movedTo  = (/** @type {string} */ d) => carriedFrom(winnerOn.get(d), d);
        /** Does a listed day cost a day? Every listed day does, unless the list shows days it does not count. */
        const costs    = (/** @type {string} */ d) => !charged || charged.has(d);

        // Cut at every year end FIRST, so a 28 Dec → 1 Jan booking puts its January day under
        // January's year — the owner's decision at v23.11, argued in the header.
        const segments = splitAtYearEnd(periods, dateList);
        for (const y of bookedYears(segments)) addXmas(y);
        const years = [...new Set([...bookedYears(segments), ...Object.keys(xmas)])].sort();
        const year  = pickBookedYear({ pinned: pinned[boxId], preferred: cfg.preferredYear, years });
        if (!year) return hide();

        const shown = segments.filter(p => p.start.slice(0, 4) === year);
        /** @type {Record<string, any[]>} */ const byMonth = {};
        for (const p of shown) (byMonth[p.start.slice(0, 7)] = byMonth[p.start.slice(0, 7)] || []).push(p);
        const xmasDates = xmas[year] || [];
        const xmasKey = `${year}-12`;
        if (xmasDates.length && !byMonth[xmasKey]) byMonth[xmasKey] = [];
        /**
         * The Christmas leave row, in date order in December: listed for the record, outside every count;
         * mostly nothing is stored.
         * UNLESS A LEAVE RECORD IS STORED ON ONE OF ITS DAYS (an old booking or a swapped day): the ordinary
         * list leaves it out (it costs nothing), so this row carries the two-tap ✕ for the stored days only.
         * LAID OUT LIKE EVERY OTHER ROW (owner): the same day-count pill in the same column, HOLLOW in the
         * leave colour (on record, nothing taken), with "🎄 Not counted" on a quiet second line — a wider
         * pill wrapped at 375px.
         */
        const christmasRow = () => {
            const row = deps.doc.createElement('div');
            row.className = 'al-period-row al-period-row--christmas';
            const dates = deps.doc.createElement('span');
            dates.className = 'al-period-dates';
            const first = xmasDates[0], last = xmasDates[xmasDates.length - 1];
            dates.textContent = first === last ? deps.fmtDate(first) : deps.fmtRange(first, last);
            const note = deps.doc.createElement('span');
            note.className = 'al-period-note';
            const glyph = deps.doc.createElement('span');
            glyph.setAttribute('aria-hidden', 'true');
            glyph.textContent = '🎄 ';
            // "🎄 Not counted" on screen: the tree and the 25–26 December dates already say
            // Christmas, and "Christmas · not counted" wrapped to a third line at 360px. A screen
            // reader, which hears no tree, is told.
            const said = deps.doc.createElement('span');
            said.className = 'visually-hidden';
            said.textContent = 'Christmas leave, ';
            note.append(glyph, said, 'Not counted');
            dates.appendChild(note);
            const free = deps.doc.createElement('span');
            free.className = 'al-period-free';
            free.textContent = countFn(xmasDates.length);
            row.append(dates, free);
            const stored = xmasDates.filter(d => storedDates.has(d));
            if (stored.length) {
                const s0 = stored[0], s1 = stored[stored.length - 1];
                row.appendChild(deleteButton(`the leave recorded on ${s0 === s1 ? deps.fmtDate(s0) : deps.fmtRange(s0, s1)}`,
                    s0, s1, stored.length));
            }
            return row;
        };
        /** Dates holding a stored record of this type — what the Christmas row may delete. */
        const storedDates = new Set(entries.map(e => e.date));
        /**
         * The two-tap ✕ every row that deletes ends with — one control, so the Christmas row's
         * cannot behave differently from its neighbours'.
         * @param {string} what what it deletes, in words — its name
         * @param {string} start first date it deletes, inclusive
         * @param {string} end last date it deletes, inclusive
         * @param {number} count how many days the row showed, for the confirmation
         */
        const deleteButton = (what, start, end, count) => {
            const btn = deps.doc.createElement('button');
            btn.type      = 'button';
            btn.className = 'btn-period-delete';
            // THIS MODULE OWNS EVERY STATE OF THE CONTROL — idle, confirming, and back again after the delete
            // has run, whatever it did; left to the coordinator, the "back again" put the WORD "Delete" into
            // a 44px square built for a glyph, with the aria-label still saying "Confirm". On a successful
            // delete the row is gone before anyone can see it; on a refused or failed one it stays, and that
            // is the row the admin is looking at.
            //
            // NAMED BY WHAT IT DELETES. Fifteen buttons all called "Delete" are fifteen identical
            // announcements with nothing to choose between them, and the glyph alone has no name at all.
            btn.textContent = '✕';
            btn.setAttribute('aria-label', `Delete ${what}`);
            /** One run of the delete: from the confirming tap, or — `atPress` given — from "Save anyway" on the
             *  over-allowance question it asked (`'asked'`), carrying what was on screen at the tap.
             *  @param {any} [atPress] */
            const run = (atPress) => {
                // FOCUS IS HANDED ON, NOT DROPPED. A delete that lands re-renders the list and destroys this
                // control — and a focused element that is removed hands focus to <body>, so a keyboard user's
                // next Tab would begin at the burger. From "Save anyway", which had focus and goes with the
                // bar, focus follows the delete.
                const hadFocus = !!atPress || deps.doc.activeElement === btn;
                const pos = [...body.querySelectorAll('.btn-period-delete')].indexOf(btn);
                // Whatever the delete does — succeeds, is refused, throws, asks — the control comes
                // back to idle. On success the box has already re-rendered and this node is
                // detached, which is harmless; on every other path it is the node on screen.
                Promise.resolve(deps.onDelete(type, memberName, start, end, feedbackEl, btn, count, { resume: run, atPress }))
                    .catch(() => {})
                    .then((outcome) => {
                        disarmConfirm(btn, '✕');
                        // It ASKED (the over-allowance bar): focus is the bar's now, and its Cancel hands it back.
                        if (outcome === 'asked' || !hadFocus || !focusStillWith(btn)) return;   // gone on elsewhere meanwhile (two-tap.js)
                        // Still here (refused, or failed): back to this ✕. Gone: the ✕ now in its
                        // place, the year chip, or — the list emptied and hid — the line saying why.
                        if (!box.hidden && body.contains(btn)) { btn.focus(); return; }
                        const left = box.hidden ? [] : [...body.querySelectorAll('.btn-period-delete')];
                        /** @type {any} */ (left[Math.min(pos, left.length - 1)]
                            ?? (box.hidden ? null : body.querySelector('.al-year-chip.is-active'))
                            ?? deps.doc.getElementById(feedbackId))?.focus();
                    });
            };
            btn.addEventListener('click', () => {
                if (!twoTap(btn, 'Delete?', '✕')) return;   // arms, or the same gesture's second tap
                run();
            });
            return btn;
        };

        // A CHIP ACTIVATED FROM THE KEYBOARD MUST STILL BE FOCUSED AFTERWARDS. The re-render below
        // destroys every node, and a focused element that is removed hands focus to <body> — so
        // Enter on a chip would land a keyboard user back at the top of the page with no way to
        // tell which year they had just chosen. Remembered here, restored at the end.
        const active = deps.doc.activeElement;
        const refocusChip = !!(active && body.contains(active) && active.classList?.contains('al-year-chip'));

        body.innerHTML = '';

        // YEAR CHIPS — only years that HAVE bookings, so a chip can never lead to an empty list.
        // Rendered even when there is one, because it is what tells the reader which year the
        // months below belong to: the month headers no longer repeat it fifteen times.
        const bar = deps.doc.createElement('div');
        bar.className = 'al-year-bar';
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', 'Year');
        for (const y of years) {
            const chip = deps.doc.createElement('button');
            chip.type      = 'button';
            chip.className = 'al-year-chip' + (y === year ? ' is-active' : '');
            chip.textContent = y;
            chip.setAttribute('aria-pressed', String(y === year));
            chip.addEventListener('click', () => { pinned[boxId] = y; render(cfg); });
            bar.appendChild(chip);
        }
        body.appendChild(bar);

        const feedbackEl = deps.doc.getElementById(feedbackId);
        for (const key of Object.keys(byMonth).sort()) {
            const monthDiv = deps.doc.createElement('div');
            monthDiv.className = 'al-period-month';
            // The month alone — the chip above owns the year. Repeating it on every header was
            // fifteen copies of the one fact the card had no way to change.
            const hdr = deps.doc.createElement('div');
            hdr.className = 'al-period-month-hdr';
            hdr.textContent = deps.monthAbb[parseInt(key.slice(5, 7), 10) - 1];
            monthDiv.appendChild(hdr);

            let xmasPending = key === xmasKey && xmasDates.length > 0;
            for (const p of byMonth[key]) {
                if (xmasPending && xmasDates[0] < p.start) { monthDiv.appendChild(christmasRow()); xmasPending = false; }
                const dateStr = p.start === p.end ? deps.fmtDate(p.start) : deps.fmtRange(p.start, p.end);
                const row = deps.doc.createElement('div');
                row.className = 'al-period-row';

                const dates = deps.doc.createElement('span');
                dates.className = 'al-period-dates';
                dates.textContent = dateStr;
                // A segment of a booking that crossed the year end says so — a lone "Fri 1 Jan" otherwise
                // reads as a one-day booking somebody made, rather than the tail of the Christmas week. The
                // VISIBLE marker is an arrow — leading for a segment continued from the previous year,
                // trailing for one that continues into the next — because the sentence wrapped the pill and
                // the delete control onto a second line at 375px. The sentence, with the actual date, is kept
                // for screen readers.
                if (p.splitFrom && p.splitTo) {
                    const isHead = p.start === p.splitFrom;
                    const isTail = p.end === p.splitTo;
                    /** @param {'before'|'after'} where @param {string} arrow @param {string} phrase */
                    const mark = (where, arrow, phrase) => {
                        const cont = deps.doc.createElement('span');
                        cont.className = 'al-period-cont';
                        const glyph = deps.doc.createElement('span');
                        glyph.setAttribute('aria-hidden', 'true');
                        glyph.textContent = arrow;
                        const said = deps.doc.createElement('span');
                        said.className = 'visually-hidden';
                        said.textContent = ` ${phrase}`;
                        cont.append(glyph, said);
                        if (where === 'before') dates.prepend(cont); else dates.appendChild(cont);
                    };
                    // WITH THE YEAR: the active chip gives a sighted reader the year, but a screen-reader
                    // user tabbing straight to the row's ✕ would hear "continued from Mon 28 Dec" with no
                    // year in earshot. `fmtDate` omits it on purpose for the visible column; the hidden
                    // phrase is the one place it costs nothing to say.
                    if (!isHead) mark('before', '←', `continued from ${deps.fmtDate(p.splitFrom)} ${p.splitFrom.slice(0, 4)}`);
                    if (!isTail) mark('after',  '→', `continues to ${deps.fmtDate(p.splitTo)} ${p.splitTo.slice(0, 4)}`);
                }
                // A January day moved to the previous year's allowance is listed here, under its own date,
                // and counted on the banner the year before — so the row says so (header). …while it is
                // CHARGED: a moved day a Spare week's four has since made free keeps its stored year, but
                // comes out of no allowance, so it is not said to.
                const moved = dateList.filter(d => d >= p.start && d <= p.end && movedTo(d) !== null && costs(d));
                if (moved.length) {
                    const note = deps.doc.createElement('span');
                    note.className = 'al-period-note';
                    note.textContent = `${moved.length === 1 ? '1 day' : `${moved.length} days`} from ${movedTo(moved[0])}’s allowance`;
                    dates.appendChild(note);
                }
                // A SPARE WEEK USES AT MOST FOUR (owner, 21 Nov 2026): the days past it are listed,
                // since the member is off, and the row says why the pill counts fewer.
                const inRow = dateList.filter(d => d >= p.start && d <= p.end);
                const chargedHere = charged ? inRow.filter(d => charged.has(d)).length : p.count;
                const uncharged = charged ? inRow.length - chargedHere : 0;
                if (uncharged > 0) {
                    const note = deps.doc.createElement('span');
                    note.className = 'al-period-note';
                    note.textContent = `${uncharged === 1 ? '1 Spare day' : `${uncharged} Spare days`} not counted — a Spare week uses at most 4`;
                    dates.appendChild(note);
                }
                row.appendChild(dates);

                const count = deps.doc.createElement('span');
                count.className = countClass;
                count.textContent = countFn(chargedHere);
                row.appendChild(count);

                row.appendChild(deleteButton(dateStr, reach(p.start, -1), reach(p.end, 1), p.count));
                monthDiv.appendChild(row);
            }
            if (xmasPending) monthDiv.appendChild(christmasRow());
            body.appendChild(monthDiv);
        }
        // …and the year those days come out of names them, since its own list cannot show them.
        const next = String(Number(year) + 1);
        const lent = dateList.filter(d => d.startsWith(`${next}-01-`) && movedTo(d) === Number(year) && costs(d)).length;
        if (lent) {
            const foot = deps.doc.createElement('p');
            foot.className = 'ly-note';
            foot.textContent = `Also from ${year}’s allowance: ${lent === 1 ? '1 day' : `${lent} days`} in January ${next}, listed under ${next}.`;
            body.appendChild(foot);
        }
        if (refocusChip) /** @type {HTMLElement|null} */ (bar.querySelector('.al-year-chip.is-active'))?.focus();
        /** @type {HTMLElement} */ (box).hidden = false;
        // The box now has a height for the first time, which is the one moment a deep link can
        // land on it. No-op unless somebody arrived by one.
        deps.onRendered?.(boxId);
    }

    /** Choose a box's year as if its chip had been tapped — the Calendar's "View recorded leave"
     *  link names one. Safe with any value: `pickBookedYear` ignores a pinned year the
     *  member has no bookings in, so a link can never open an empty list.
     *  @param {string} boxId @param {string} year */
    function pin(boxId, year) { pinned[boxId] = year; }

    return { render, resetPinned, pin };
}

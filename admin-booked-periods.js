// @ts-check
/**
 * admin-booked-periods.js — THE RECORDED-DATES LIST, AND WHICH YEAR OF IT YOU ARE LOOKING AT: the "Recorded Annual
 * Leave dates" and "Recorded absence dates" sub-cards on admin.html, one renderer with an injected config and no DOM
 * of its own, so the choice of year can be tested in Node.
 *
 * ── EVERY DATE APPEARS IN THE YEAR IT FALLS IN, EXACTLY ONCE (owner decision) ──
 * A booking Mon 28 Dec → Fri 1 Jan is SPLIT at the year end: leave is counted, capped and asked about PER YEAR. No
 * total is printed here: the banner owns the figures, this the dates. One kind of day is filed apart from its
 * allowance: a January day moved to the previous year's allowance (leave-year.js) stays under its own year, its row
 * names the year it comes from, and that year's list ends with a line naming the days it lends.
 *
 * A year with nothing in it reads as "no leave recorded", so `pickBookedYear` only ever returns a year IN its list,
 * or null. The two-tap ✕ and the feedback fade are two-tap.js and feedback-line.js.
 */

import { carriedFrom } from './leave-year.js';
import { computePeriodDeleteIds, withOutrankedManualCopies, christmasDayName, mergeBookedPeriods } from './override-utils.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { MONTH_ABB, isSunday } from './date-format.js';
import { namedDays, isRestGap, addDays, fmtPeriodDate, fmtPeriodRange } from './admin-period-dates.js';
import { twoTap, disarmConfirm, focusStillWith } from './two-tap.js';
import { redrawInPlace } from './card-collapse.js';

/**
 * What a row's ✕ deletes, and the line that says so.
 * · The records are `computePeriodDeleteIds`', less LEAVE stored on Christmas Day or Boxing Day unless this is the
 *   Christmas row, which has its own ✕. An absence has no such row: its days there are the row's own, listed and counted.
 * · The older copies they outrank go too (`withOutrankedManualCopies`), or a copy resurfaces as the day's value.
 * · The line counts the days the row's pill COUNTED, and names what else went: uncounted days of the same type (a Spare week's fifth and sixth,
 *   free leave on a rest day), older copies' days, and a Sunday whose rest-day correction went, so its shift is back.
 * · The Christmas row's line names the days, not a count: "Deleted 2 days of Annual Leave" would read as two days
 *   back on the allowance (owner decision).
 * @param {{ overrides: any[], type: string, memberName: string, start: string, end: string,
 *           isRestGap: (d: string) => boolean, listedCount?: number, moved?: (ids: string[]) => string }} args
 *   moved — what the delete does to each year's leave (`deleteYearWords`), or '': said with the count, before any Sunday's own sentence
 * @returns {{ ids: string[], said: string }}
 */
export function periodDelete({ overrides, type, memberName, start, end, isRestGap, listedCount, moved = () => '' }) {
    const christmasRow = isChristmasClosureDate(start) && isChristmasClosureDate(end);
    const byId = new Map(overrides.map(o => [o.id, o]));
    const own = computePeriodDeleteIds(overrides, { type, memberName, start, end, isRestGap }).filter(id => {
        const o = byId.get(id);
        return christmasRow || !(type === 'annual_leave' && o?.type === type && isChristmasClosureDate(o.date));
    });
    const ids = [...withOutrankedManualCopies(overrides, own)];
    /** The records behind some ids, each day once, in date order. @param {string[]} list @param {(o: any) => boolean} which */
    const datesOf = (list, which) => [...new Set(list.map(id => byId.get(id)).filter(o => o && which(o)).map(o => o.date))].sort();
    const days = datesOf(own, o => o.type === type).length;
    const listed = listedCount ?? days;
    const more = days - listed;
    const older = ids.filter(id => !own.includes(id));
    const olderOn = datesOf(older, () => true);
    // A Sunday still at rest under what goes (a roster PDF printed it so) is not back on the roster.
    const gone = new Set(ids), sundays = datesOf(own, o => o.type === 'correction')
        .filter(d => !overrides.some(o => o.memberName === memberName && o.date === d && o.value === 'RD' && !gone.has(o.id)));
    // The booking receipt's own words, so a delete undoes what the receipt said.
    const what = type === 'annual_leave' ? `day${(listed || days) !== 1 ? 's' : ''} of Annual Leave` : `absence day${listed !== 1 ? 's' : ''}`;
    const one = sundays.length === 1;
    const xmasDays = christmasRow
        ? datesOf(own, o => o.type === type).map(christmasDayName).join(' and ') : '';
    const shift = moved(ids);
    return { ids, said: (xmasDays ? `✓ Deleted the ${type === 'annual_leave' ? 'leave' : 'absence'} recorded on ${xmasDays} for ${memberName}`
        : `✓ Deleted ${listed || days} ${what} for ${memberName}`
        + (!listed ? ` that ${days === 1 ? 'was' : 'were'} not counted` : more > 0 ? `, and ${more} more day${more === 1 ? ' that was' : 's that were'} not counted` : ''))
        + (older.length ? `, and ${older.length === 1 ? 'an earlier entry' : `${older.length} earlier entries`} for ${namedDays(olderOn)}` : '')
        + (shift ? ` — ${shift}` : '')
        + (sundays.length ? `. ${namedDays(sundays)}, set as ${one ? 'a rest day' : 'rest days'} for this `
            + `${type === 'annual_leave' ? 'leave' : 'absence'}, ${one ? 'is' : 'are'} back on the roster.` : '') };
}

/**
 * Split merged periods at every year end. Each segment's `count` is recomputed from `dateList` (a period bridges
 * unbooked rest days), and its `start`/`end` are always booked dates.
 * @param {{ start: string, end: string, count: number }[]} periods
 * @param {string[]} dateList the sorted booked ISO dates the periods were merged from
 * @returns {{ start: string, end: string, count: number, splitFrom?: string, splitTo?: string }[]}
 *   `splitFrom`/`splitTo`: the parent booking's start and end, on every segment that is NOT the whole booking, so a
 *   lone 1 Jan can say it continues from 28 Dec.
 */
export function splitAtYearEnd(periods, dateList) {
    const dates = Array.isArray(dateList) ? dateList : [];
    /** @type {{ start: string, end: string, count: number, splitFrom?: string, splitTo?: string }[]} */
    const out = [];
    for (const p of periods || []) {
        if (!p || typeof p.start !== 'string' || typeof p.end !== 'string') continue;
        const inRange = dates.filter(d => d >= p.start && d <= p.end);
        if (p.start.slice(0, 4) === p.end.slice(0, 4) || inRange.length === 0) { out.push(p); continue; }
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
 * The years this member has bookings in, ascending. A segment's START year is every one of its dates' year, since
 * none crosses a year end after `splitAtYearEnd`.
 *
 * @param {{ start: string }[]} periods year-bounded segments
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
 * Which year the list shows, in order:
 *   1. `pinned` — the reader tapped a year chip (the caller drops it on a member change).
 *   2. `preferred` — the year the rest of the card is about (the AL banner's).
 *   3. the most recent year with data, for a member whose bookings are all past.
 * Only ever a year in `years`: anything else renders an empty list, which reads as "nothing booked".
 * @param {{ pinned?: string|null, preferred?: string|null, years: string[] }} o
 * @returns {string|null}
 */
export function pickBookedYear({ pinned, preferred, years }) {
    const has = /** @param {unknown} y */ y => typeof y === 'string' && years.includes(y);
    if (has(pinned))    return /** @type {string} */ (pinned);
    if (has(preferred)) return /** @type {string} */ (preferred);
    return years.length ? years[years.length - 1] : null;
}

/**
 * One list's settings. `consumes`: whether a recorded date counts. The AL card passes `consumesEntitlement`, so list
 * and banner share one rule; the absence card passes none. `listed`: which dates are SHOWN where that differs — a
 * Spare day past its week's four is listed, not counted (owner decision).
 * @typedef {{ type: string, memberName: string, boxId: string, bodyId: string,
 *           consumes?: (memberObj: any, dateStr: string, ovByDate: Map<string, any>|null) => boolean,
 *           listed?: (memberObj: any, dateStr: string, ovByDate: Map<string, any>|null) => boolean,
 *           countFn: (n: number) => string, countClass: string, feedbackId: string,
 *           preferredYear?: string|null, christmas?: Record<string, string[]>,
 *           christmasFor?: (year: string) => string[] }} ListConfig
 */

/** One row: a booking, or its part in this year. `charged` is what its pill counts, `uncharged` the listed days it
 *  does not; `moved` how many come out of `movedYear`'s allowance; `deleteFrom`/`deleteTo` what its ✕ reaches.
 *  @typedef {ReturnType<typeof splitAtYearEnd>[number] & { charged: number, uncharged: number, moved: number, movedYear: number|null,
 *     deleteFrom: string, deleteTo: string }} BookedRow */

/** What the list says, before any of it is drawn. `lent`: the days of next January this year's allowance pays for.
 *  @typedef {{ years: string[], year: string, months: { month: string, rows: BookedRow[] }[],
 *     xmasDates: string[], xmasStored: string[], lent: number }} ListPlan */

/** What a run of dates is and how it reads (admin-period-dates.js). */
const DATE_RULES = { isSunday, mergePeriods: mergeBookedPeriods, isRestGap, addDays, monthAbb: MONTH_ABB,
    fmtDate: fmtPeriodDate, fmtRange: fmtPeriodRange };

/**
 * Build the renderer over injected handles. The date rules and words default to the app's own (a test may stand in for
 * one).
 * @param {{
 *   doc: Document,
 *   getEntries: (memberName: string, type: string) => any[],
 *   hasAuthority: (memberName: string) => boolean,
 *   memberFor: (name: string) => any,
 *   memberDateMap?: (name: string) => Map<string, any>,
 *   onDelete: (type: string, memberName: string, start: string, end: string, feedbackEl: any, btn: any,
 *              listedCount: number, ask: { resume: ((atPress: any) => void), atPress?: any }) => (void | 'asked' | Promise<void | 'asked'>),
 *   onRendered?: (boxId: string) => void,
 * } & Partial<typeof DATE_RULES>} given
 */
export function createBookedPeriods(given) {
    const deps = { ...DATE_RULES, ...given };
    /** Pinned year per box id — an explicit tap. @type {Record<string,string|null>} */
    const pinned = {};

    /** Forget every pinned choice, on a member change: it was not made about THIS person. */
    function resetPinned() { for (const k of Object.keys(pinned)) delete pinned[k]; }


    /**
     * Everything the list shows, or null when there is nothing to show.
     * @param {ListConfig} cfg @returns {ListPlan|null}
     */
    function planList(cfg) {
        const { type, memberName, boxId } = cfg;
        if (!memberName) return null;
        // NOT READ IS NOT NOTHING BOOKED: a CAPPED all-staff read leaves some of an unread member's rows in the
        // cache, which would show a partial history as the whole.
        if (!deps.hasAuthority(memberName)) return null;

        const entries   = deps.getEntries(memberName, type);
        const memberObj = deps.memberFor(memberName);
        // WHAT THE LIST COUNTS MUST BE WHAT THE ENTITLEMENT COUNTS, so `cfg.consumes` is that rule INJECTED;
        // filtering only Sundays would list leave on rest days the banner ignores.
        // The map is built ONCE per render. `consumesEntitlement` reads `replacedType` from it, and the MERGE reads
        // it (a WORKED rest day splits two runs). The ✕'s reach does not (`deleteReach`).
        const ovByDate  = deps.memberDateMap ? deps.memberDateMap(memberName) : null;
        const { consumes, listed } = cfg;
        const shows     = listed ?? consumes;
        const stored    = new Set(entries.map(e => e.date));
        const dateList  = [...stored].filter(d => !deps.isSunday(d) && (!shows || shows(memberObj, d, ovByDate))).sort();
        /** Listed days that cost nothing: a Spare week's fifth and sixth (owner decision). */
        const free      = new Set(listed && consumes ? dateList.filter(d => !consumes(memberObj, d, ovByDate)) : []);
        const periods   = dateList.length ? deps.mergePeriods(dateList,
            d => deps.isRestGap(d, memberObj, ovByDate), d => deps.addDays(d, 1)) : [];
        // FIRST, so a 28 Dec → 1 Jan booking puts its January day under January's year (owner decision, header).
        const segments  = splitAtYearEnd(periods, dateList);

        const xmas  = christmasByYear(cfg, bookedYears(segments));
        const years = [...new Set([...bookedYears(segments), ...Object.keys(xmas)])].sort();
        const year  = pickBookedYear({ pinned: pinned[boxId], preferred: cfg.preferredYear, years });
        if (!year) return null;

        // A January day moved to the previous year's allowance says so on its row (header) while it is CHARGED: one a
        // Spare week's four has since made free comes out of no allowance.
        const recordOn = new Map(entries.map(e => [e.date, e]));
        const movedTo  = (/** @type {string} */ d) => free.has(d) ? null : carriedFrom(recordOn.get(d), d);
        /** @param {ReturnType<typeof splitAtYearEnd>[number]} p @returns {BookedRow} */
        const rowOf = (p) => {
            const days = dateList.filter(d => d >= p.start && d <= p.end), moved = days.filter(d => movedTo(d) !== null);
            const uncharged = days.filter(d => free.has(d)).length;
            return { ...p, uncharged, charged: listed && consumes ? days.length - uncharged : p.count,
                moved: moved.length, movedYear: moved.length ? movedTo(moved[0]) : null,
                deleteFrom: deleteReach(p.start, -1, stored, dateList, memberObj), deleteTo: deleteReach(p.end, 1, stored, dateList, memberObj) };
        };
        const shown     = segments.filter(p => p.start.slice(0, 4) === year);
        const xmasDates = xmas[year] || [];
        const months    = [...new Set([...shown.map(p => p.start.slice(0, 7)), ...(xmasDates.length ? [`${year}-12`] : [])])].sort();
        return {
            years, year, xmasDates,
            xmasStored: xmasDates.filter(d => stored.has(d)),
            months: months.map(month => ({ month, rows: shown.filter(p => p.start.startsWith(month)).map(rowOf) })),
            lent: dateList.filter(d => d.startsWith(`${Number(year) + 1}-01-`) && movedTo(d) === Number(year)).length,
        };
    }

    /**
     * CHRISTMAS LEAVE (owner decision) — year → the member's Christmas leave dates, which the owner asked to be
     * RECORDED here. Derived from the roster, never stored, never counted (christmas-leave.js), and a year it falls
     * in has something to show even when nothing else was booked.
     *
     * `christmas` stops at this calendar year, so no LATER year grows a chip from Christmas alone. But a later year
     * on screen anyway (it has bookings, or the reader or a link pinned it) must show its Christmas, and a link to a
     * year holding only Christmas must not fall back to another: `christmasFor` answers for exactly those.
     * @param {ListConfig} cfg @param {string[]} booked the years with bookings @returns {Record<string, string[]>}
     */
    function christmasByYear({ christmas, christmasFor, boxId }, booked) {
        const xmas = { ...(christmas || {}) };
        for (const y of [pinned[boxId], ...booked]) {
            if (!christmasFor || !y || !/^\d{4}$/.test(y) || y in xmas) continue;
            const dates = christmasFor(y);
            if (dates.length) xmas[y] = dates;
        }
        return xmas;
    }

    /**
     * A ROW'S ✕ ALSO TAKES THE UNCOUNTED LEAVE AT ITS EDGES. Free leave on a rest day is not listed, so a delete from
     * first to last listed date would leave it at either END with no row to remove it from. The reach walks out
     * through rest days only, and stops at a Sunday, the year end, and Christmas Day and Boxing Day, whose stored
     * leave is the Christmas row's to delete.
     * @param {string} edge @param {1|-1} dir @param {Set<string>} stored @param {string[]} dateList @param {any} memberObj
     */
    function deleteReach(edge, dir, stored, dateList, memberObj) {
        let out = edge;
        for (let d = deps.addDays(edge, dir), i = 0; i < 6 && d.slice(0, 4) === edge.slice(0, 4)
            // NO DATE MAP, ON PURPOSE: the reach walks over the rest days the booking spanned AS ROSTERED. Do not
            // "fix" it by adding the merge's.
            && !deps.isSunday(d) && !isChristmasClosureDate(d) && deps.isRestGap(d, memberObj); d = deps.addDays(d, dir), i++) {
            if (stored.has(d) && !dateList.includes(d)) out = d;
        }
        return out;
    }


    /** @template {keyof HTMLElementTagNameMap} T @param {T} tag @param {string} [className] @param {string} [text] */
    function make(tag, className, text) {
        const el = deps.doc.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined) el.textContent = text;
        return el;
    }

    /** A glyph for the eye, and its words for a screen reader. @param {string} glyph @param {string} words */
    function glyphAndWords(glyph, words) {
        const seen = make('span', undefined, glyph);
        seen.setAttribute('aria-hidden', 'true');
        return [seen, make('span', 'visually-hidden', words)];
    }

    /** One day's words, or a range's. @param {string} start @param {string} end */
    const datesText = (start, end) => start === end ? deps.fmtDate(start) : deps.fmtRange(start, end);

    /**
     * The two-tap ✕ every row that deletes ends with, the Christmas row's included.
     * @param {{ cfg: ListConfig, box: HTMLElement, body: HTMLElement }} list
     * @param {string} what what it deletes, in words — its name
     * @param {string} start first date it deletes, inclusive
     * @param {string} end last date it deletes, inclusive
     * @param {number} count how many days its pill counted, for the confirmation
     */
    function deleteButton({ cfg, box, body }, what, start, end, count) {
        const feedbackEl = deps.doc.getElementById(cfg.feedbackId);
        // THIS MODULE OWNS EVERY STATE OF THE CONTROL: idle, confirming, and back to idle after the delete, whatever
        // it did, since on a refused or failed one the row stays on screen.
        // NAMED BY WHAT IT DELETES: fifteen buttons called "Delete" give a screen reader nothing to choose between.
        const btn = make('button', 'btn-period-delete', '✕');
        btn.type  = 'button';
        btn.setAttribute('aria-label', `Delete ${what}`);
        /** One run of the delete: from the confirming tap, or, with `atPress`, from "Save anyway" on the
         *  over-allowance question it asked, carrying what was on screen at the tap. @param {any} [atPress] */
        const run = (atPress) => {
            // FOCUS IS HANDED ON, NOT DROPPED: a delete that lands destroys this control, and focus falling to <body>
            // puts the next Tab at the burger. "Save anyway" had focus and goes with the bar, so it counts too.
            const hadFocus = !!atPress || deps.doc.activeElement === btn;
            const pos = [...body.querySelectorAll('.btn-period-delete')].indexOf(btn);
            // Back to idle on every path. After a success this node is detached, which is harmless.
            Promise.resolve(deps.onDelete(cfg.type, cfg.memberName, start, end, feedbackEl, btn, count, { resume: run, atPress }))
                .catch(() => {})
                .then((outcome) => {
                    disarmConfirm(btn, '✕');
                    // It ASKED: focus is the bar's now, and its Cancel hands it back.
                    if (outcome === 'asked' || !hadFocus || !focusStillWith(btn)) return;   // moved on meanwhile (two-tap.js)
                    // Still here (refused, or failed): this ✕. Gone: the ✕ now in its place, the year chip, or — the
                    // list emptied and hid — the line saying why.
                    if (!box.hidden && body.contains(btn)) { btn.focus(); return; }
                    const left = box.hidden ? [] : [...body.querySelectorAll('.btn-period-delete')];
                    /** @type {any} */ (left[Math.min(pos, left.length - 1)]
                        ?? (box.hidden ? null : body.querySelector('.al-year-chip.is-active'))
                        ?? deps.doc.getElementById(cfg.feedbackId))?.focus();
                });
        };
        btn.addEventListener('click', () => {
            if (!twoTap(btn, 'Delete?', '✕')) return;   // arms, or the same gesture's second tap
            run();
        });
        return btn;
    }

    /**
     * The Christmas leave row, in date order in December: listed for the record, outside every count. Mostly nothing
     * is stored; where a leave record IS stored on one of its days, the ordinary list leaves it out (it costs
     * nothing), so this row carries the two-tap ✕ for those days only.
     * LAID OUT LIKE EVERY OTHER ROW (owner): the same pill in the same column, HOLLOW in the leave colour, with "🎄
     * Not counted" on a quiet second line. A wider pill wraps at 375px.
     * @param {Parameters<typeof deleteButton>[0]} list @param {ListPlan} plan
     */
    function christmasRow(list, { xmasDates, xmasStored }) {
        const row   = make('div', 'al-period-row al-period-row--christmas');
        const dates = make('span', 'al-period-dates', datesText(xmasDates[0], xmasDates[xmasDates.length - 1]));
        // The tree and the dates already say Christmas, and a longer note wraps at 360px. A screen reader, which
        // hears no tree, is told.
        const note  = make('span', 'al-period-note');
        note.append(...glyphAndWords('🎄 ', 'Christmas leave, '), 'Not counted');
        dates.appendChild(note);
        row.append(dates, make('span', 'al-period-free', list.cfg.countFn(xmasDates.length)));
        if (xmasStored.length) {
            const s0 = xmasStored[0], s1 = xmasStored[xmasStored.length - 1];
            row.appendChild(deleteButton(list, `the leave recorded on ${datesText(s0, s1)}`, s0, s1, xmasStored.length));
        }
        return row;
    }

    /**
     * A segment of a booking that crossed the year end says so, or a lone "Fri 1 Jan" reads as a one-day booking. An
     * arrow on screen, because the sentence wraps the row at 375px; the sentence for screen readers.
     * @param {HTMLElement} dates @param {BookedRow} p
     */
    function markContinued(dates, { start, end, splitFrom, splitTo }) {
        if (!splitFrom || !splitTo) return;
        // WITH THE YEAR: the active chip tells a sighted reader, but a screen-reader user tabbing to the row's ✕
        // would hear none.
        const mark = (/** @type {string} */ arrow, /** @type {string} */ says, /** @type {string} */ iso) => {
            const cont = make('span', 'al-period-cont');
            cont.append(...glyphAndWords(arrow, ` ${says} ${deps.fmtDate(iso)} ${iso.slice(0, 4)}`));
            return cont;
        };
        if (start !== splitFrom) dates.prepend(mark('←', 'continued from', splitFrom));
        if (end !== splitTo) dates.appendChild(mark('→', 'continues to', splitTo));
    }

    /** @param {Parameters<typeof deleteButton>[0]} list @param {BookedRow} p */
    function bookedRow(list, p) {
        const dateStr = datesText(p.start, p.end);
        const row     = make('div', 'al-period-row');
        const dates   = make('span', 'al-period-dates', dateStr);
        markContinued(dates, p);
        const note = (/** @type {string} */ text) => dates.appendChild(make('span', 'al-period-note', text));
        if (p.moved) note(`${p.moved === 1 ? '1 day' : `${p.moved} days`} from ${p.movedYear}’s allowance`);
        // A SPARE WEEK USES AT MOST FOUR (owner decision): the days past it are listed, since the member is off, and
        // the row says why the pill counts fewer.
        if (p.uncharged) note(`${p.uncharged === 1 ? '1 Spare day' : `${p.uncharged} Spare days`} not counted — a Spare week uses at most 4`);
        row.append(dates, make('span', list.cfg.countClass, list.cfg.countFn(p.charged)),
            deleteButton(list, dateStr, p.deleteFrom, p.deleteTo, p.charged));
        return row;
    }

    /**
     * YEAR CHIPS — only years that HAVE bookings, so a chip never leads to an empty list. Shown even for one year:
     * the month headers do not repeat it.
     * @param {ListConfig} cfg @param {ListPlan} plan
     */
    function yearBar(cfg, { years, year }) {
        const bar = make('div', 'al-year-bar');
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', 'Year');
        for (const y of years) {
            const chip = make('button', 'al-year-chip' + (y === year ? ' is-active' : ''), y);
            chip.type  = 'button';
            chip.setAttribute('aria-pressed', String(y === year));
            chip.addEventListener('click', () => { pinned[cfg.boxId] = y; render(cfg); });
            bar.appendChild(chip);
        }
        return bar;
    }

    /** One month's rows, the Christmas row in date order among December's.
     *  @param {Parameters<typeof deleteButton>[0]} list @param {ListPlan} plan @param {ListPlan['months'][number]} month */
    function monthBlock(list, plan, { month, rows }) {
        const div = make('div', 'al-period-month');
        div.appendChild(make('div', 'al-period-month-hdr', deps.monthAbb[parseInt(month.slice(5, 7), 10) - 1]));
        const xmas = month.endsWith('-12') && plan.xmasDates.length ? plan.xmasDates[0] : null;
        const at   = xmas ? rows.findIndex(p => xmas < p.start) : -1;
        const drawn = rows.map(p => bookedRow(list, p));
        if (xmas) drawn.splice(at === -1 ? drawn.length : at, 0, christmasRow(list, plan));
        div.append(...drawn);
        return div;
    }

    /** Draw one list, or hide its box. @param {ListConfig} cfg */
    function render(cfg) {
        const box  = deps.doc.getElementById(cfg.boxId);
        const body = deps.doc.getElementById(cfg.bodyId);
        if (!box || !body) return;
        const plan = planList(cfg);
        if (!plan) { box.hidden = true; return; }

        // A CHIP ACTIVATED FROM THE KEYBOARD MUST STILL BE FOCUSED AFTERWARDS: the redraw destroys every node, and
        // focus would fall to <body>.
        const active = deps.doc.activeElement;
        const refocusChip = !!(active && body.contains(active) && active.classList?.contains('al-year-chip'));

        redrawInPlace(body, () => {
            body.innerHTML = '';
            const bar = yearBar(cfg, plan);
            body.appendChild(bar);
            for (const month of plan.months) body.appendChild(monthBlock({ cfg, box, body }, plan, month));
            // Name the January days this year's allowance pays for: its own list cannot show them.
            const { year, lent } = plan, next = Number(year) + 1;
            if (lent) body.appendChild(make('p', 'ly-note',
                `Also from ${year}’s allowance: ${lent === 1 ? '1 day' : `${lent} days`} in January ${next}, listed under ${next}.`));
            if (refocusChip) /** @type {HTMLElement|null} */ (bar.querySelector('.al-year-chip.is-active'))?.focus();
        });
        box.hidden = false;
        // The box has a height for the first time: the one moment a deep link can land on it.
        deps.onRendered?.(cfg.boxId);
    }

    /** Choose a box's year as if its chip had been tapped, for a link that names one. Safe with any value:
     *  `pickBookedYear` ignores a year with no bookings. @param {string} boxId @param {string} year */
    function pin(boxId, year) { pinned[boxId] = year; }

    /** A booking has landed: a year chosen before it must not go on hiding it, beside a banner and a receipt that name the
     *  new days. Kept while any of them is in it. @param {string} boxId @param {string[]} dates the days written */
    function showBooked(boxId, dates) {
        const year = pinned[boxId];
        if (year && dates.length && !dates.some(d => d.startsWith(year))) delete pinned[boxId];
    }

    return { render, resetPinned, pin, showBooked };
}

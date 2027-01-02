// @ts-check
// admin-al-projection.js — what an Annual Leave booking WILL do, decided once for every surface.
//
// One pure answer from the stored state AND the admin's current answers, so the preview, the over-allowance warning
// and the write cannot disagree. It decides; it does not render or touch Firestore.
//
// The rule it adds to `consumesEntitlement`: a day costs leave if the admin has DECLARED it swapped, or the record
// already says it is contracted work. Without the first, a swapped day is invisible until written; without the
// second, the week grid re-asks what its `shift` override already answered.
//
// Each surface asks by option (owner decision): the range card SKIPS every rest day it would have asked about
// (`skipRestDays`); the week grid WARNS about each, a recorded rest day included (`askRecordedRest`), and counts an
// accepted one; the leave sheet's comparison passes neither (al-leave-compare.js).

import { projectAnnualLeaveOverage, getBaseShift } from './roster-data.js';
import { parseISODate, isSunday } from './date-format.js';
import { isRestShift, isBeforeMemberStart, nextLeaveYear, winnersByDate, christmasDayName, isRosterImport } from './override-utils.js';
import { TYPES, WORKED_OVERRIDE_TYPES } from './admin-shift-types.js';
import { ABSENT, swapDecisionDates, restDayLeaveDates, rangeWriteDates, absenceHiddenDates, replacedTypeOnWrite } from './al-swapped-days.js';
import { consumesEntitlement, countedAlDates, entitlementFor, isWorkingDate, winningEntriesOfType, lowersAllowance,
    spareWeekDays, allowanceYearsReached } from './al-entitlement.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { carriedFrom, leaveYearOf } from './leave-year.js';
import { dayWords } from './admin-save-receipt.js';
import { namedDays, formatDisplay } from './admin-period-dates.js';
import { andList } from './status-text.js';

/**
 * What a booking of `dates` for `member` will actually do. The sets are apart because a preview that merges them is
 * wrong:
 *   `unanswered` — a rest day whose question has no answer. Blocks the save.
 *   `consuming` — written, and costs a day.
 *   `freeWritten` — written, and costs nothing (an `rdw` day: declining overtime is not leave).
 *   `skipped` — not written: Sundays, and rest days answered "free". Never holds a `consuming` date.
 *   `answeredFree` — the subset of `skipped` answered "rest day — free", plus CHRISTMAS DAY AND BOXING DAY with no
 *     work recorded, unasked because leave there never costs. `christmas` names those. The week grid acts on this,
 *     never on `skipped`: a rule about RANGES must not decide a deliberate row edit.
 *   `lieuLost` — a written day whose WORK earned a day in lieu (a worked Boxing Day, every grade): the allowance
 *     drops by one. A Dispatcher's bank holiday is not one (owner decision: `lieuDays` is the clerks').
 *   `alreadyBooked` — already holding leave, written again at the same cost; still in `consuming`/`freeWritten`. A
 *     free rest day answered "swapped" is NOT in it: its cost changes.
 *   `charged` — how far the balance moves (after less before): the figure the preview and receipt say.
 *   `byYear` — `charged` per year, unmoved years left out. `spent` — the sum of the years that rise.
 *   `capFreed` — new days charged that freed an already booked day of the same Spare week: "at no cost".
 *   `writes` — the leave records as the save will write them, with `swapped`, for `overridesAfterSave`.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member without it nothing can be judged
 * @param {string[]} args.dates every date the booking covers
 * @param {Map<string, any>|null} [args.ovByDate] the overrides in play, keyed by date
 * @param {Map<string, boolean>|null} [args.swapAnswers] date → `true` (swapped, counts) / `false` (genuine rest,
 *   free). A date ABSENT is unanswered, which is a state, not a default.
 * @param {boolean} [args.skipRestDays] THE RANGE CARD (owner decision): every asked day is skipped as if answered
 *   "free", none is unanswered, and `swapAnswers` is not read.
 * @param {boolean} [args.askRecordedRest] THE WEEK GRID (owner decision): asks about `restDayLeaveDates`, so a rest
 *   day recorded on the day (a `correction`) is warned about too, and an accepted warning (`true`) counts. Off, it
 *   asks about `swapDecisionDates`.
 * @returns {{asked: string[], unanswered: string[], consuming: string[], freeWritten: string[],
 *            skipped: string[], answeredFree: string[], christmas: string[], writing: string[], lieuLost: string[],
 *            alreadyBooked: string[], charged: number, spent: number, byYear: Array<{year: number, charged: number}>, capFreed: number,
 *            writes: Array<{date: string, type: string, value: string, swapped: boolean}>}}
 */
export function projectAlBooking({ member, dates, ovByDate: given = null, swapAnswers = null, skipRestDays = false,
    askRecordedRest = false }) {
    const empty = { asked: [], unanswered: [], consuming: [], freeWritten: [], skipped: [], answeredFree: [], christmas: [], writing: [], lieuLost: [],
        alreadyBooked: [] };
    if (!member || !Array.isArray(dates)) return { ...empty, charged: 0, spent: 0, byYear: [], capFreed: 0, writes: [] };
    // `isWorkingDate` dereferences the map, so it may not be null.
    const ovByDate = given ?? new Map();

    const all = [...new Set(dates)].sort();
    const asked = (askRecordedRest ? restDayLeaveDates : swapDecisionDates)({ dates: all, memberObj: member, ovByDate });
    const askedSet = new Set(asked);

    /** @type {string[]} */ const unanswered = [];
    /** @type {string[]} */ const consuming = [];
    /** @type {string[]} */ const freeWritten = [];
    /** @type {string[]} */ const skipped = [];
    /** @type {string[]} */ const answeredFree = [];
    /** @type {string[]} */ const christmas = [];
    /** @type {string[]} */ const writing = [];
    /** @type {string[]} */ const lieuLost = [];
    /** @type {string[]} */ const alreadyBooked = [];
    /** @type {Set<string>} */ const swappedSet = new Set();

    for (const date of all) {
        if (askedSet.has(date)) {
            const answer = skipRestDays ? false
                : swapAnswers && typeof swapAnswers.get === 'function' ? swapAnswers.get(date) : undefined;
            if (answer === undefined) { unanswered.push(date); continue; }
            if (answer !== true) { skipped.push(date); answeredFree.push(date); continue; }
            swappedSet.add(date);
        } else if (isBeforeMemberStart(member, parseISODate(date)) || !isWorkingDate(member, date, ovByDate)) {
            // A Sunday, a rest day the record settled, or a day before the start date (never written:
            // `rangeWriteDates`).
            skipped.push(date);
            if (isChristmasClosureDate(date)) { answeredFree.push(date); christmas.push(date); }
            continue;
        }
        // What each costs is decided once, below, on the leave as it will stand.
        writing.push(date);
        if (lowersAllowance(member, date, ovByDate)) lieuLost.push(date);
    }

    // EVERY DAY IS COSTED ON THE LEAVE AS IT WILL STAND. A Spare week spends its four in date order across new and
    // saved days (`pastSpareWeekCap`), so costing against the SAVED leave alone reads a whole new week as six. The
    // booking's leave goes on the map as the save writes it, and the ONE rule is asked again of every day.
    const afterMap = new Map(ovByDate);
    for (const d of writing) afterMap.set(d, writtenLeave(member.name, d, ovByDate.get(d), swappedSet.has(d)));
    const costs = (/** @type {Map<string, any>} */ map, /** @type {string} */ d) =>
        map.get(d)?.type === 'annual_leave' && consumesEntitlement(member, d, map);
    const charging = writing.filter(d => consumesEntitlement(member, d, afterMap));
    consuming.splice(0, consuming.length, ...charging);
    freeWritten.splice(0, freeWritten.length, ...writing.filter(d => !charging.includes(d)));
    // Already leave, and not a day this save starts charging. A booked day that a Spare week's four now leaves free
    // is still already booked.
    alreadyBooked.splice(0, alreadyBooked.length,
        ...writing.filter(d => ovByDate.get(d)?.type === 'annual_leave' && !(costs(afterMap, d) && !costs(ovByDate, d))));
    // What the balance moves by: after less before, over the booking's days and the rest of each Spare week it
    // touches.
    const touched = new Set(writing);
    for (const d of writing) for (const w of spareWeekDays(d)) touched.add(w);
    let charged = 0;
    for (const d of touched) charged += Number(costs(afterMap, d)) - Number(costs(ovByDate, d));
    // By year, because a Spare week over New Year spends its four across two allowances: a December day can charge
    // one year and give a day back to the next. Each day counts in its leave year (`leaveYearOf`).
    /** @type {Map<number, number>} */ const perYear = new Map();
    const shift = (/** @type {Map<string, any>} */ map, /** @type {string} */ d, /** @type {number} */ by) => {
        if (!costs(map, d)) return;
        const y = leaveYearOf({ ...map.get(d), date: d });
        perYear.set(y, (perYear.get(y) ?? 0) + by);
    };
    for (const d of touched) { shift(afterMap, d, 1); shift(ovByDate, d, -1); }
    const byYear = [...perYear].filter(([, c]) => c !== 0).sort(([a], [b]) => a - b).map(([year, c]) => ({ year, charged: c }));
    // Every year's rise, so a day given back to one year never hides a day taken from another.
    const spent = byYear.reduce((n, y) => n + Math.max(0, y.charged), 0);
    // New days FREE ON BALANCE: booking the Monday of a Spare week whose Wednesday to Saturday are booked charges the
    // Monday and frees the Saturday. Counted once here, so the preview, the Spare note and the receipt all say "at no
    // cost". Never netted across years.
    const newIn = (/** @type {number} */ y) => consuming.filter(d => !alreadyBooked.includes(d)
        && leaveYearOf({ ...afterMap.get(d), date: d }) === y).length;
    const years = new Set([...byYear.map(y => y.year), ...consuming.map(d => leaveYearOf({ ...afterMap.get(d), date: d }))]);
    let capFreed = 0;
    for (const y of years) capFreed += Math.max(0, newIn(y) - Math.max(0, perYear.get(y) ?? 0));

    const out = { asked, unanswered, consuming, freeWritten, skipped, answeredFree, christmas, writing, lieuLost, alreadyBooked };
    return { ...out, charged, spent, byYear, capFreed, writes: writing.map(d => ({ date: d, type: 'annual_leave', value: 'AL', swapped: swappedSet.has(d) })) };
}

/**
 * The leave record a save writes on `date`, as `recordRangeOverrides` writes it (admin-overrides.js): what it
 * replaced (a declared swap records contracted work) and the year a moved January day is charged to.
 * @param {string} memberName @param {string} date @param {any} existing the record on the day now
 * @param {boolean} swapped declared a swapped-in working day
 * @returns {any}
 */
function writtenLeave(memberName, date, existing, swapped) {
    return writtenRecord(memberName, { date, type: 'annual_leave', value: 'AL', swapped }, existing);
}

/**
 * Any record a save writes, as the writer builds it (admin-overrides.js): the newest on its day, what it replaced
 * and, for leave, its year.
 * @param {string} memberName @param {{date: string, type: string, value?: string, swapped?: boolean}} w
 * @param {any} existing the record on the day before the save
 * @returns {any}
 */
function writtenRecord(memberName, w, existing) {
    return { memberName, date: w.date, type: w.type, value: w.value ?? '', createdAt: { seconds: 4102444800 },   // 2100-01-01: the day's winner
        replacedType: replacedTypeOnWrite(existing, w.type, w.swapped),
        leaveYear: nextLeaveYear(existing, w.type, w.date) };
}

/**
 * What a booking does to each year when a Spare week over New Year moves two of them: "1 day from 2026, 1 day back to
 * 2027". '' when no year gets a day back, since the headline's figure is then the whole story.
 * @param {Array<{year: number, charged: number}>|undefined} byYear `projectAlBooking`'s
 * @returns {string}
 */
export function yearShiftWords(byYear) {
    if (!Array.isArray(byYear) || !byYear.some(y => y.charged < 0)) return '';
    const n = (/** @type {number} */ c) => `${c} day${c === 1 ? '' : 's'}`;
    return byYear.map(y => y.charged > 0 ? `${n(y.charged)} from ${y.year}` : `${n(-y.charged)} back to ${y.year}`).join(', ');
}

/**
 * …and what ANY CHANGE to the records does, where it gives one year a day back and takes one from another: take the December leave out of a Spare
 * week over New Year and its January days, free until then, cost the new year. "4 days back to 2026, 2 days from 2027", or the January figure
 * falls with nothing said. '' otherwise. THE ONE ANSWER for every delete and for Change a Shift: one of the three ways to delete said it (2 Jan 2027).
 * @param {{ member: any, overrides: any[], after: any[], dates: string[] }} a `after` — the records once it is done; `dates` — the days it touches
 * @returns {string}
 */
export function leaveYearWords({ member, overrides, after, dates }) {
    const years = [...new Set(dates.flatMap(d => [-1, 0, 1].map(n => Number(String(d).slice(0, 4)) + n)))].sort();
    const count = (/** @type {any[]} */ list, /** @type {number} */ year) => countedAlDates({ overrides: list, member, year }).size;
    const byYear = years.map(year => ({ year, charged: count(after, year) - count(overrides, year) })).filter(y => y.charged);
    return byYear.some(y => y.charged > 0) ? yearShiftWords(byYear) : '';
}

/**
 * The same for a DELETE of `rows`, one person's or several's: whose leave it moves, and how. Only people whose records have been read.
 * @param {{ rows: any[], members: any[], overrides: any[], isRead: (memberName: string) => boolean }} a
 * @returns {Array<{ memberName: string, words: string }>}
 */
export function deleteYearWords({ rows, members, overrides, isRead }) {
    const gone = new Set(rows.map(r => r?.id)), after = overrides.filter(o => !gone.has(o.id));
    return [...new Set(rows.map(r => r?.memberName))].filter(n => n && isRead(n)).map(memberName => ({ memberName,
        words: leaveYearWords({ member: members.find(m => m.name === memberName), overrides, after, dates: rows.filter(r => r?.memberName === memberName).map(r => r.date) }) }))
        .filter(x => x.words);
}

/**
 * …as Saved Changes says it after what it deleted, each person named where the rows are several people's; '' where no year's leave moves.
 * @param {Parameters<typeof deleteYearWords>[0]} a @param {string} [lead] '' after a line that says Annual Leave already
 * @returns {string}
 */
export function deleteYearsSaid(a, lead = 'Annual Leave') {
    const moved = deleteYearWords(a), several = new Set(a.rows.map(r => r?.memberName)).size > 1;
    return moved.length ? ` — ${moved.map(m => `${lead}${several ? ` for ${m.memberName}` : ''}${lead && ': '}${m.words}`).join('; ')}` : '';
}

/**
 * What a leave booking records, counted once for the range preview and the receipt.
 *   `held` days already holding leave, written again at their cost — never new
 *   `charged` what the save takes (`spent`); null for a projection with no leave lists (the Absence card's)
 *   `free` new days at no cost (RDW, a Spare day past four, `capFreed`), never one taking a lieu day back
 *   `lieuWritten` new days taking a day in lieu back (`lieuLost`): NAMED beside the count, never added to it
 *   `recorded` the headline's count: `charged` + `held.length`
 * @param {any} projection `projectAlBooking`'s answer
 * @returns {{ held: string[], charged: number|null, free: number, capFreed: number, lieuWritten: string[], recorded: number|null }}
 */
export function bookingTally(projection) {
    const held = new Set(/** @type {string[]} */ (projection?.alreadyBooked ?? []));
    const lieu = /** @type {string[]} */ (projection?.lieuLost ?? []);
    const capFreed = typeof projection?.capFreed === 'number' ? projection.capFreed : 0;
    const charged = typeof projection?.spent === 'number' ? projection.spent : null;
    const free = (Array.isArray(projection?.freeWritten)
        ? projection.freeWritten.filter((/** @type {string} */ d) => !lieu.includes(d) && !held.has(d)).length : 0) + capFreed;
    return { held: [...held], charged, free, capFreed, lieuWritten: lieu.filter(d => !held.has(d)),
        recorded: charged === null ? null : charged + held.size };
}

/**
 * The days a leave range leaves alone, by kind: one list for the preview and the receipt.
 *   `rest` — rest days, Sundays and days set as rest, in date order;
 *   `keptLeave` — the subset of `rest` and `christmas` already holding leave: skipping never deletes, so say so;
 *   `christmas` — Christmas Day and Boxing Day, never counted;
 *   `beforeStart` — days before the member's start date, never written.
 * The worked Sundays the save SETS as rest (`rangeSundayCorrections`), and those it leaves worked (`rangeWorkedSundays`),
 * are none of these: the caller passes both as `sundays`.
 * @param {{ projection: any, member: any, sundays?: string[], ovByDate?: Map<string, any>|null }} args
 * @returns {{ rest: string[], keptLeave: string[], christmas: string[], beforeStart: string[] }}
 */
export function rangeSkippedDays({ projection, member, sundays = [], ovByDate = null }) {
    const skipped = /** @type {string[]} */ (projection?.skipped ?? []);
    const christmas = /** @type {string[]} */ (projection?.christmas ?? []);
    const other = skipped.filter(d => !christmas.includes(d) && !sundays.includes(d));
    const before = (/** @type {string} */ d) => isBeforeMemberStart(member, parseISODate(d));
    const rest = other.filter(d => !before(d));
    const holdsLeave = (/** @type {string} */ d) => ovByDate?.get?.(d)?.type === 'annual_leave';
    return { rest, keptLeave: [...rest, ...christmas].filter(holdsLeave).sort(), christmas, beforeStart: other.filter(before) };
}

/**
 * What a RANGE booking replaces, in words: leave, an absence, Rest Day Working, an Other day or a shift changed by hand
 * goes with the save, so the preview and the receipt both name it ("Annual Leave replaced on Tue 2 Mar"). Not a day
 * already holding what is being recorded; nor a roster upload's ordinary turn, which is the shift being taken off.
 * @param {{ writing: string[], ovByDate?: Map<string, any>|null, type: string }} args `type`: what the range records
 * @returns {string[]} one phrase per kind, plain text
 */
export function replacedWords({ writing, ovByDate = null, type }) {
    /** @type {Map<string, string[]>} */ const byKind = new Map();
    for (const d of writing) {
        const ov = ovByDate?.get?.(d);
        const turn = ov?.type === 'shift' || ov?.type === 'spare_shift';
        if (!ov || ov.type === type || (turn && isRosterImport(ov))) continue;
        // Rest Day Working's value is its hours alone, so its TYPE names it.
        const kind = turn ? 'Changed shift' : ov.type === 'rdw' ? TYPES.rdw.label : dayWords(String(ov.value ?? ''));
        byKind.set(kind, [...(byKind.get(kind) ?? []), d]);
    }
    return [...byKind].map(([kind, days]) => `${kind} replaced on ${namedDays(days)}`);
}

/**
 * The Sundays a RANGE booking — leave or absence — sets as rest days: one whose BASE roster is a worked shift gets a
 * `correction`/RD, or the shift shows through the leave on the Calendar (.claude/rules/admin.md → "Sunday RD
 * corrections"). Not a day already holding a rest value, or a worked record the correction would erase.
 * `recordRangeOverrides`'s rule, stated here so the preview can name the days; they are written only beside at least
 * one day of the booking itself, which the caller checks.
 * @param {{ dates: string[], memberObj: any, ovByDate?: Map<string, any>|null }} args
 * @returns {string[]} the Sundays, in the order given
 */
export function rangeSundayCorrections({ dates, memberObj, ovByDate = null }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    return dates.filter(d => {
        if (!isSunday(d) || isRestShift(getBaseShift(memberObj, parseISODate(d)))) return false;
        const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(d) : null;
        return !(ov && (isRestShift(ov.value) || WORKED_OVERRIDE_TYPES.has(ov.type)));
    });
}

/**
 * The Sundays a RANGE leaves WORKED: one holding a turn, from the roster upload or by hand, which `rangeSundayCorrections`
 * never erases (owner decision). It is not a rest day, and the app goes on showing the turn, so each card names it and
 * says what to do. Christmas Day, Boxing Day and a day before the start date have words of their own.
 * @param {{ dates: string[], memberObj: any, ovByDate?: Map<string, any>|null }} args
 * @returns {string[]} the Sundays, in the order given
 */
export function rangeWorkedSundays({ dates, memberObj, ovByDate = null }) {
    if (!memberObj || !Array.isArray(dates)) return [];
    return dates.filter(d => {
        const ov = isSunday(d) && !isChristmasClosureDate(d) ? ovByDate?.get?.(d) : null;
        return !!ov && WORKED_OVERRIDE_TYPES.has(ov.type) && !isBeforeMemberStart(memberObj, parseISODate(d));
    });
}

/** What it goes on showing: its record's turn, else the base roster's. @param {{ type?: string }|null|undefined} ov @param {string} [base] */
const turnOn = (ov, base) => (ov?.type === 'rdw' ? TYPES.rdw.label : ov?.type === 'spare_shift' || (!ov && base === 'SPARE') ? 'a Spare turn' : 'a shift');

/** The preview's words for them, a phrase per kind. Said of the DAY, so as true of the reader's own as of a colleague's.
 *  @param {string[]} dates @param {Map<string, any>|null|undefined} ovByDate @param {import('./roster-data.js').TeamMember|null} [memberObj] @returns {string[]} */
export function workedSundayWords(dates, ovByDate, memberObj = null) {
    /** @type {Map<string, string[]>} */ const by = new Map();
    for (const d of dates) { const turn = turnOn(ovByDate?.get(d), memberObj ? getBaseShift(memberObj, parseISODate(d)) : ''); by.set(turn, [...(by.get(turn) ?? []), d]); }
    return [...by].map(([turn, ds]) => ds.length === 1
        ? `${namedDays(ds)} still shows ${turn}: change it in Change a Shift if it won’t be worked`
        : `${namedDays(ds)} still show ${turn}: change them in Change a Shift if they won’t be worked`);
}

/** The receipt's line for one of them, in the week grid's receipt form.
 *  @param {string} date @param {{ type?: string }|null|undefined} ov */
export const workedSundayLine = (date, ov) =>
    `${formatDisplay(date)} — still shows ${turnOn(ov)}: change it in Change a Shift if it won’t be worked`;

/**
 * What an ABSENCE range does to the ALLOWANCE. It spends no leave, but over a day whose WORK earned a day in lieu (a
 * worked Boxing Day) it takes that day back, and must say so. Built from the writer's own dates and
 * `projectAlOverage` given nothing spent, so no rule is copied.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member without it nothing is judged
 * @param {string} args.memberName the name, for the message
 * @param {Array<any>} args.overrides every override the page holds
 * @param {Map<string, any>|null} [args.ovByDate] the member's overrides in play, keyed by date
 * @param {string[]} args.dates every date the range covers
 * @param {boolean} [args.figuresUnchecked] as `projectAlOverage`
 * @param {boolean} [args.figuresLastChecked] as `projectAlOverage`
 * @returns {{ writing: string[], lieuLost: string[], leftAlone: string[],
 *             overage: {over:number, projectedTotal:number, headline:string, detail:string}|null }}
 *   `writing` the dates recorded as absent; `lieuLost` those whose day in lieu goes; `leftAlone` the rest days
 *     holding a record the Calendar DOES show (RDW, leave), passed over (`absenceHiddenDates`) and named so the
 *     manager can deal with each; `overage` the confirmation message, naming the days in lieu, or null.
 */
export function projectAbsenceRange({ member, memberName, overrides, ovByDate = null, dates, figuresUnchecked = false, figuresLastChecked = false }) {
    if (!member || !Array.isArray(dates)) return { writing: [], lieuLost: [], leftAlone: [], overage: null };
    const ov = ovByDate ?? new Map();
    const writing = rangeWriteDates({ type: ABSENT.type, dates, memberObj: member, ovByDate: ov });
    const leftAlone = absenceHiddenDates({ dates, memberObj: member, ovByDate: ov });
    if (!writing.length) return { writing, lieuLost: [], leftAlone, overage: null };
    const writes = [...writing.map(date => ({ date, ...ABSENT })),
        ...rangeSundayCorrections({ dates, memberObj: member, ovByDate: ov }).map(date => ({ date, type: 'correction', value: 'RD' }))];
    const lieuLost = writing.filter(date => lowersAllowance(member, date, ov, ABSENT));
    const overage = projectAlOverage({ member, memberName, overrides, consuming: [],
        after: overridesAfterSave(overrides, { memberName, writes }), figuresUnchecked, figuresLastChecked });
    return { writing, lieuLost, leftAlone,
        overage: overage && lieuLost.length ? { ...overage, detail: `${lieuGoesWords(lieuLost, 'absent')} · ${overage.detail}` } : overage };
}

/**
 * How the previews name the days in lieu a booking takes back: Christmas Day and Boxing Day by name. Only a worked
 * Boxing Day earns one today, so a date is the fallback.
 * @param {string[]} dates ISO dates, ascending @param {'leave'|'absent'} [as] @returns {string}
 */
export function lieuGoesWords(dates, as = 'leave') {
    const name = (/** @type {string} */ d) => christmasDayName(d) ?? parseISODate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    const list = andList(dates.map(name));
    return dates.length > 1
        ? `${list} recorded as ${as}, so the days of leave in lieu earned by working them are taken back`
        : `${list} recorded as ${as}, so the day of leave in lieu earned by working it is taken back`;
}

/**
 * The days a range preview names beside its headline that the headline does not count: "Also: 1 rest day not counted;
 * …". A line of its own under the headline, and a line for each part, because five run together were read as one
 * block. No brackets (a part can carry its own) and upright: a long italic sentence is hard to read on a phone.
 * @param {string[]} parts @returns {string} HTML
 */
export function alsoNote(parts) {
    const said = parts.filter(Boolean);
    return said.length ? `. <span class="preview-also">Also: ${said.join('; <br>')}</span>` : '';
}

/** The Sundays a range sets as rest days — a shift, or a Spare day, on the base roster — as its preview names them; '' for none.
 *  @param {number} n @returns {string} */
export function sundayShiftWords(n) {
    return n ? `${n === 1 ? '1 rostered Sunday set as a rest day' : `${n} rostered Sundays set as rest days`} (Sundays aren’t contracted)` : '';
}

/**
 * The overrides as they will stand once a save lands — what the ALLOWANCE is read from, because a save can move the
 * allowance as well as spend it (a worked Boxing Day's day in lieu). The writes are the newest records on their
 * dates, so `shouldReplaceOverride` makes them winners, as the real documents will be.
 * @param {Array<any>} overrides every override in play
 * @param {object} save
 * @param {string} save.memberName whose records the writes are
 * @param {Array<{date: string, type: string, value?: string, swapped?: boolean}>} [save.writes] `swapped` marks a
 *   rest day declared a swapped-in working day
 * @param {Iterable<string>} [save.deleteIds] the ids of the records it deletes
 * @returns {Array<any>}
 */
export function overridesAfterSave(overrides, { memberName, writes = [], deleteIds = [] }) {
    const gone = new Set(deleteIds);
    const kept = (overrides || []).filter(o => !(o && gone.has(o.id)));
    // Built as the writer writes them, or leave over a swapped rest day and a Spare week's four would cost
    // differently here from once saved.
    const before = winnersByDate(overrides, memberName);
    return [...kept, ...writes.map(w => writtenRecord(memberName, w, before.get(w.date)))];
}

/**
 * The clerks' figures as every over-allowance check here is told of them: only 'loaded' is trusted, and 'stale' is a
 * refresh that failed, not a check. The one reading of what the page knows, for every card that asks.
 * @param {{ state: () => string, held?: () => boolean }|null|undefined} allowance the page's (admin-app.js); without
 *   it they are taken as known
 * @returns {{ figuresUnchecked: boolean, figuresLastChecked: boolean }} as `projectAlOverage`
 */
export const figuresTrust = (allowance) => ({ figuresUnchecked: !!allowance && allowance.state() !== 'loaded',
    figuresLastChecked: !!allowance?.held?.() });

/**
 * Would this save put the member over entitlement in any year it touches? Per calendar YEAR; returns the FIRST
 * overage, or null.
 *
 * ONE PICTURE: every year is counted, and its allowance read, from `after`. Adding the new days to the saved count
 * would double-charge a Spare week whose end was already booked.
 * `consuming` is the caller's projection, not a re-derivation, so each surface warns about exactly what it writes.
 * A null entitlement skips the year and the write goes ahead: refusing to judge is not refusing to record.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member
 * @param {string} args.memberName the name, for the message
 * @param {Array<any>} args.overrides every override the page holds — the picture BEFORE the save
 * @param {string[]} args.consuming the dates this save will charge
 * @param {Array<any>} args.after REQUIRED: the overrides once the save lands (`overridesAfterSave`). Missing, the
 *   call THROWS: null means "no bar", so a caller that forgot it would let every over-allowance save through in
 *   silence.
 * @param {boolean} [args.figuresUnchecked] the clerks' stored allowances are not known (admin-override-store.js →
 *   `allowanceFiguresState`), so the entitlement is the code's own and a stored LOWER figure could have the save
 *   over. A year whose counted leave RISES or allowance FALLS then warns that the sheet could not be checked
 *   (`unchecked: true`, `over: 0`). A save that leaves every year as it was raises nothing; a real overage is said as
 *   one.
 * @param {boolean} [args.figuresLastChecked] with `figuresUnchecked`: the page holds the clerks' figures from an
 *   earlier read ('stale'), so the entitlement is that figure and the warning says so.
 * @returns {{over:number, projectedTotal:number, headline:string, detail:string, unchecked?: boolean}|null}
 */
export function projectAlOverage({ member, memberName, overrides, consuming, after, figuresUnchecked = false, figuresLastChecked = false }) {
    if (!member || !Array.isArray(consuming)) return null;
    if (!Array.isArray(after)) throw new TypeError('projectAlOverage: `after` (overridesAfterSave) is required');
    const counted = (/** @type {Array<any>} */ ovs, /** @type {string} */ y) => countedAlDates({ overrides: ovs, member, year: y }).size;
    const rises = (/** @type {string} */ y) => counted(after, y) > counted(overrides, y);
    // The year each day will spend: its own, unless a January day already moved to the year before, which a re-save
    // carries forward (`nextLeaveYear`).
    const winners = new Map(winningEntriesOfType(overrides, member.name, 'annual_leave').map(o => [o.date, o]));
    const yearFor = (/** @type {string} */ d) => String(carriedFrom(winners.get(d), d) ?? d.substring(0, 4));
    // Judged only if its counted leave rises: re-saving booked days charges nothing, and a member already over must
    // not be told the save "will be N days over".
    const yearSet = new Set([...new Set(consuming.map(yearFor))].filter(rises));
    // And every year whose allowance the save LOWERS, spent in or not: deleting a worked Boxing Day can leave a
    // member over with nothing booked. Never one it RAISES, or a save that leaves a member better off tells them they
    // are over. A Boxing Day also reaches the NEXT year, which holds its day in lieu (owner decision), and the rest
    // of the chain: moving one year's day in lieu can take a day from the year after next (`allowanceYearsReached`).
    const before = new Set(overrides), later = new Set(after);
    const changed = [
        ...after.filter(o => o && o.memberName === member.name && !before.has(o)),
        ...overrides.filter(o => o && o.memberName === member.name && !later.has(o)),
    ];
    for (const y of allowanceYearsReached(member, changed.map(o => String(o.date)), [overrides, after]).map(String)) {
        const was = entitlementFor(member, y, overrides), now = entitlementFor(member, y, after);
        if (was !== null && now !== null && now < was) yearSet.add(y);
    }
    // And every year whose counted leave rises with nothing booked in it: removing a December day of a Spare week
    // over New Year moves a charge onto a January day.
    for (const y of new Set(changed.flatMap(o => spareWeekDays(String(o.date)).map(d => d.substring(0, 4))))) {
        if (rises(y)) yearSet.add(y);
    }
    /** @type {{over:number, projectedTotal:number, headline:string, detail:string, unchecked: boolean}|null} */
    let unchecked = null;
    for (const yearStr of [...yearSet].sort()) {
        const entitlement = entitlementFor(member, yearStr, after);
        if (entitlement === null) continue;
        const existingALDates = countedAlDates({ overrides: after, member, year: yearStr });
        const overage = projectAnnualLeaveOverage({ name: memberName, year: yearStr, existingALDates, newALDates: [], entitlement });
        if (overage) return overage;
        // The first year this save takes from is warned about, unless a later year is over outright, which is said
        // first.
        if (figuresUnchecked && !unchecked) {
            const projectedTotal = existingALDates.size;
            const was = entitlementFor(member, yearStr, overrides);
            if (projectedTotal > counted(overrides, yearStr) || (was !== null && entitlement < was)) {
                const used = `${projectedTotal} ${projectedTotal === 1 ? 'day' : 'days'}`;
                unchecked = { over: 0, projectedTotal, unchecked: true,
                    headline: `${memberName}’s ${yearStr} allowance couldn’t be checked against the clerks’ leave sheet`,
                    detail: figuresLastChecked
                        ? `By the allowance when last checked: ${used} used of ${entitlement} allowed in ${yearStr}. The sheet may have changed since.`
                        : `By the app’s own figure: ${used} used of ${entitlement} allowed in ${yearStr}. The sheet’s figure may be different.` };
            }
        }
    }
    return unchecked;
}

/**
 * The over-allowance answer for a booking `projectAlBooking` has projected: the leave card's ONE composition
 * (admin-al.js `overageFor`), held here so tests run what the card runs.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member
 * @param {string} args.memberName
 * @param {Array<any>} args.overrides every override the page holds — the picture BEFORE the save
 * @param {{ consuming: string[], writes: any[] }} args.projection `projectAlBooking`'s answer
 * @param {boolean} [args.figuresUnchecked] as `projectAlOverage`
 * @param {boolean} [args.figuresLastChecked] as `projectAlOverage`
 * @returns {ReturnType<typeof projectAlOverage>}
 */
export function bookingOverage({ member, memberName, overrides, projection, figuresUnchecked = false, figuresLastChecked = false }) {
    return projectAlOverage({ member, memberName, overrides, consuming: projection.consuming,
        after: overridesAfterSave(overrides, { memberName, writes: projection.writes }), figuresUnchecked, figuresLastChecked });
}

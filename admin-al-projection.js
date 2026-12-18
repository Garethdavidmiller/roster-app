// @ts-check
// admin-al-projection.js — what an Annual Leave booking WILL do, decided once for every surface.
//
// One pure answer to "what will this save mean?", from the stored state AND the admin's current answers, so
// the preview, the over-allowance warning and the write cannot disagree (a preview once called a day
// "skipped" that Save then counted). It decides; it does not render or touch Firestore.
//
// The rule it adds to `consumesEntitlement`: a day consumes entitlement if the admin has DECLARED it swapped,
// or the record already says it is contracted work. Without the first a swapped day is invisible until
// written; without the second the week grid would re-ask a question its `shift` override already answered.
//
// Both surfaces ask this one module, by option (owner, 30 Nov 2026): the range card SKIPS every rest day it
// would have asked about (`skipRestDays`); the week grid WARNS about each, a recorded rest day included
// (`askRecordedRest`), and counts an accepted one; the leave sheet's comparison passes neither
// (al-leave-compare.js).
//
// `rangeSundayCorrections` is both range cards' Sunday rule (which worked Sundays a booking sets as rest),
// here so the preview and receipt name those days before the write rather than calling them "skipped".

import { projectAnnualLeaveOverage, getBaseShift } from './roster-data.js';
import { parseISODate, isSunday } from './date-format.js';
import { isRestShift, isBeforeMemberStart, nextLeaveYear, shouldReplaceOverride } from './override-utils.js';
import { WORKED_OVERRIDE_TYPES } from './admin-shift-types.js';
import { swapDecisionDates, restDayLeaveDates, rangeWriteDates, absenceHiddenDates, replacedTypeOnWrite } from './al-swapped-days.js';
import { consumesEntitlement, countedAlDates, entitlementFor, isWorkingDate, winningEntriesOfType, lowersAllowance,
    spareWeekDays, allowanceYearsReached } from './al-entitlement.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { carriedFrom, leaveYearOf } from './leave-year.js';

/**
 * What a booking of `dates` for `member` will actually do — four sets, because the preview was wrong
 * precisely where it collapsed them:
 *   `unanswered`  — a rest day whose question has not been answered. Blocks the save.
 *   `consuming`   — will be written AND will cost a day.
 *   `freeWritten` — will be written and cost nothing (an `rdw` day: declining overtime is not leave).
 *   `skipped`     — not written at all: Sundays, and rest days answered "free".
 *   `answeredFree` — the subset of `skipped` asked and answered "rest day — free"; CHRISTMAS DAY AND BOXING DAY
 *                   with no work recorded join it unasked (leave there never costs). `christmas` names those.
 * The week grid acts on the ANSWER (`answeredFree`), never on `skipped`: a rule about RANGES must not decide
 * a deliberate row edit. `skipped` must never include a `consuming` date — the bug this module exists for.
 *   `lieuLost`    — a written day whose WORK earned a day in lieu (a worked Boxing Day, every grade): the allowance
 *                   drops by one. Read off the allowance itself (`lowersAllowance`). A Dispatcher's bank holiday is
 *                   not one (owner, 29 Nov 2026: `lieuDays` is the clerks' figure).
 *   `alreadyBooked` — a day already holding leave, written again at the same cost; still in `consuming`/`freeWritten`
 *                   (the check never charged it twice), named so the preview says "2 new days, 3 already booked".
 *                   A free rest day answered "swapped" is NOT in it: its cost changes.
 *   `charged`  — how far the balance moves (after less before) — the figure the preview and receipt say.
 *   `byYear`   — `charged` per year, unmoved years left out (differs only when a Spare week spans New Year).
 *   `spent`    — the sum of the years that rise.
 *   `capFreed` — new days charged that leave their year's balance unchanged because they freed a day of the same
 *                Spare week already booked; said "at no cost", so no surface charges them twice.
 *   `writes`   — the leave records as the save will write them, with `swapped`, for `overridesAfterSave`.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member the team-member object; without it nothing can be judged
 * @param {string[]} args.dates every date the booking covers
 * @param {Map<string, any>|null} [args.ovByDate] the overrides in play, keyed by date
 * @param {Map<string, boolean>|null} [args.swapAnswers] date → `true` (swapped, counts) /
 *        `false` (genuine rest, free). A date ABSENT is unanswered, which is a state, not a default.
 * @param {boolean} [args.skipRestDays] THE RANGE CARD (owner, 30 Nov 2026: "The multi-day annual leave
 *        pickers should continue to skip rest days"): every asked day is skipped, as one answered "free"
 *        is — nothing written, named in `answeredFree` for the preview and the receipt — and none is
 *        unanswered. `swapAnswers` is not read.
 * @param {boolean} [args.askRecordedRest] THE WEEK GRID (owner, 30 Nov 2026): the asked days are
 *        `restDayLeaveDates` — a rest day recorded on the day (a `correction`) is warned about too, and
 *        an accepted warning (`true`) writes the leave as counting. Off, `asked` is `swapDecisionDates`'
 *        days, which the leave sheet's comparison reads (al-leave-compare.js).
 * @returns {{asked: string[], unanswered: string[], consuming: string[], freeWritten: string[],
 *            skipped: string[], answeredFree: string[], christmas: string[], writing: string[], lieuLost: string[],
 *            alreadyBooked: string[], charged: number, spent: number, byYear: Array<{year: number, charged: number}>, capFreed: number,
 *            writes: Array<{date: string, type: string, value: string, swapped: boolean}>,
 *            counts: {asked:number, unanswered:number, consuming:number, freeWritten:number,
 *                     skipped:number, answeredFree:number, christmas:number, writing:number, lieuLost:number,
 *                     alreadyBooked:number}}}
 */
export function projectAlBooking({ member, dates, ovByDate: given = null, swapAnswers = null, skipRestDays = false,
    askRecordedRest = false }) {
    const empty = { asked: [], unanswered: [], consuming: [], freeWritten: [], skipped: [], answeredFree: [], christmas: [], writing: [], lieuLost: [],
        alreadyBooked: [] };
    if (!member || !Array.isArray(dates)) return { ...empty, charged: 0, spent: 0, byYear: [], capFreed: 0, writes: [], counts: _counts(empty) };
    // Omitted means "nothing in play", as it does for every rule below — `isWorkingDate` alone
    // dereferences the map, and threw on the first ordinary working day without one.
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
            // The range card asks nothing: a rest day there is skipped, named as one answered "free" is.
            const answer = skipRestDays ? false
                : swapAnswers && typeof swapAnswers.get === 'function' ? swapAnswers.get(date) : undefined;
            if (answer === undefined) { unanswered.push(date); continue; }
            // "rest day — free": not written, by either surface. `answeredFree` is the half of
            // `skipped` that is an ANSWER rather than a range rule — see the block comment above.
            if (answer !== true) { skipped.push(date); answeredFree.push(date); continue; }
            swappedSet.add(date);
        } else if (isBeforeMemberStart(member, parseISODate(date)) || !isWorkingDate(member, date, ovByDate)) {
            // Not asked and not worked: a Sunday, a rest day the record already settled, or a day before
            // the member's start date, which the range writer never writes (`rangeWriteDates`).
            skipped.push(date);
            // A Christmas day is never asked because its answer is fixed — see `answeredFree` above.
            if (isChristmasClosureDate(date)) { answeredFree.push(date); christmas.push(date); }
            continue;
        }
        // What each written day COSTS is decided below, once, on the leave as it will stand.
        writing.push(date);
        // The work that day is what earns the day in lieu, and the leave replaces it.
        if (lowersAllowance(member, date, ovByDate)) lieuLost.push(date);
    }

    // EVERY DAY IS COSTED ON THE LEAVE AS IT WILL STAND. A Spare week spends its four in date order across
    // the booking's new days and the saved ones (`pastSpareWeekCap`), so costing against the SAVED leave
    // alone reads a whole new week as six, and a second copy of the cap would charge in a different order
    // from the count. So the booking's own leave is added to the map exactly as the save writes it
    // (`writtenLeave`), and the ONE rule is asked again of every day.
    const afterMap = new Map(ovByDate);
    for (const d of writing) afterMap.set(d, writtenLeave(member.name, d, ovByDate.get(d), swappedSet.has(d)));
    const costs = (/** @type {Map<string, any>} */ map, /** @type {string} */ d) =>
        map.get(d)?.type === 'annual_leave' && consumesEntitlement(member, d, map);
    const charging = writing.filter(d => consumesEntitlement(member, d, afterMap));
    consuming.splice(0, consuming.length, ...charging);
    freeWritten.splice(0, freeWritten.length, ...writing.filter(d => !charging.includes(d)));
    // Already leave, and not a day this save starts charging (a rest day now answered "swapped" is a new
    // day spent). A day already booked that a Spare week's four now leaves free is still already booked.
    alreadyBooked.splice(0, alreadyBooked.length,
        ...writing.filter(d => ovByDate.get(d)?.type === 'annual_leave' && !(costs(afterMap, d) && !costs(ovByDate, d))));
    // What the balance actually moves by: every day whose cost can change — the booking's, and the rest
    // of each Spare week it touches — after less before. Equal to the new days charged, except where a
    // week's four moved between days already booked and days booked now.
    const touched = new Set(writing);
    for (const d of writing) for (const w of spareWeekDays(d)) touched.add(w);
    let charged = 0;
    for (const d of touched) charged += Number(costs(afterMap, d)) - Number(costs(ovByDate, d));
    // …AND BY YEAR. A Spare week over New Year spends its four across two allowances, so booking a December
    // day can charge 2026 and give a day back to 2027: nothing moves in total, and each year moves by one.
    // Each day is charged to the year its leave counts in (`leaveYearOf`, a moved January day included),
    // before and after.
    /** @type {Map<number, number>} */ const perYear = new Map();
    const shift = (/** @type {Map<string, any>} */ map, /** @type {string} */ d, /** @type {number} */ by) => {
        if (!costs(map, d)) return;
        const y = leaveYearOf({ ...map.get(d), date: d });
        perYear.set(y, (perYear.get(y) ?? 0) + by);
    };
    for (const d of touched) { shift(afterMap, d, 1); shift(ovByDate, d, -1); }
    const byYear = [...perYear].filter(([, c]) => c !== 0).sort(([a], [b]) => a - b).map(([year, c]) => ({ year, charged: c }));
    // What the save SPENDS — every year's rise, so a day given back to one year never hides a day taken from another.
    const spent = byYear.reduce((n, y) => n + Math.max(0, y.charged), 0);
    // …and the new days the week's four make FREE ON BALANCE. Booking the Monday of a Spare week whose
    // Wednesday to Saturday are already booked charges the Monday and frees the Saturday, so the day is in
    // `consuming` and the balance does not move. Counted here, once, so the preview, the Spare note and the
    // receipt all say "at no cost" of it, never "uses 1 day" under "No days". Only a week's cap can free a
    // day that was costing, so it is never negative. Per year: a new day is free on balance only when its OWN
    // year's count does not move — never netted across years.
    const newIn = (/** @type {number} */ y) => consuming.filter(d => !alreadyBooked.includes(d)
        && leaveYearOf({ ...afterMap.get(d), date: d }) === y).length;
    const years = new Set([...byYear.map(y => y.year), ...consuming.map(d => leaveYearOf({ ...afterMap.get(d), date: d }))]);
    let capFreed = 0;
    for (const y of years) capFreed += Math.max(0, newIn(y) - Math.max(0, perYear.get(y) ?? 0));

    const out = { asked, unanswered, consuming, freeWritten, skipped, answeredFree, christmas, writing, lieuLost, alreadyBooked };
    return { ...out, charged, spent, byYear, capFreed, writes: writing.map(d => ({ date: d, type: 'annual_leave', value: 'AL', swapped: swappedSet.has(d) })),
        counts: _counts(out) };
}

/**
 * The leave record a save writes on `date`, as `recordRangeOverrides` writes it (admin-overrides.js):
 * what it replaced (`replacedType` — a declared swap records contracted work), and the year a moved
 * January day is charged to (`leaveYear`). The projection and `overridesAfterSave` cost the leave as it
 * will stand with this, so a swapped rest day costs a day there just as it will once saved.
 * @param {string} memberName @param {string} date @param {any} existing the record on the day now
 * @param {boolean} swapped declared a swapped-in working day
 * @returns {any}
 */
function writtenLeave(memberName, date, existing, swapped) {
    return writtenRecord(memberName, { date, type: 'annual_leave', value: 'AL', swapped }, existing);
}

/**
 * Any record a save writes, as the writer builds it (admin-overrides.js): the newest on its day, what it
 * replaced and, for leave, its year. One recipe for `writtenLeave` and `overridesAfterSave`.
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
 * What a booking does to each year, when it does different things to two: "1 day from 2026, 1 day back to
 * 2027". A Spare week over New Year spends its four in date order, so a December day can take a day from one
 * year and give one back to the next. '' when no year gets a day back — then the headline's figure is the
 * whole story, as it is for every booking inside one year.
 * @param {Array<{year: number, charged: number}>|undefined} byYear `projectAlBooking`'s
 * @returns {string}
 */
export function yearShiftWords(byYear) {
    if (!Array.isArray(byYear) || !byYear.some(y => y.charged < 0)) return '';
    const n = (/** @type {number} */ c) => `${c} day${c === 1 ? '' : 's'}`;
    return byYear.map(y => y.charged > 0 ? `${n(y.charged)} from ${y.year}` : `${n(-y.charged)} back to ${y.year}`).join(', ');
}

/**
 * WHAT A LEAVE BOOKING RECORDS, COUNTED ONCE — the tally both the range preview and the receipt say.
 *   `held`        days already holding leave, written again at their cost — never new
 *   `charged`     what the save takes (`spent`); null for a projection with no leave lists (the Absence card's)
 *   `free`        new days at no cost (RDW, a Spare day past four, `capFreed`) — never a day taking a lieu day back
 *   `lieuWritten` new days taking a day in lieu back (`lieuLost`): NAMED beside the count, never added to it
 *   `recorded`    the headline's count: `charged` + `held.length`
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
 * THE DAYS A LEAVE RANGE LEAVES ALONE, BY KIND — one list for the preview and the receipt (30 Nov 2026), so
 * both name the same days. A rest day already holding leave keeps it — skipping never deletes — and both say
 * so (.claude/rules/admin.md → "AL on a rest day").
 *   `rest`        — rest days, Sundays and days set as rest, that get nothing, in date order;
 *   `keptLeave`   — the subset of `rest` and `christmas` where leave already stands, and stays;
 *   `christmas`   — Christmas Day and Boxing Day, never counted (`projection.christmas`);
 *   `beforeStart` — days before the member's start date, never written.
 * The worked Sundays the save SETS as rest (`rangeSundayCorrections`) are none of these: they are changed.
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
 * The Sundays a RANGE booking — leave or absence — sets as rest days. A Sunday in the range whose
 * BASE roster is a worked shift gets a `correction`/RD written beside the booking, so the shift does
 * not show through the leave on the Calendar (.claude/rules/admin.md → "Sunday RD corrections") —
 * unless the day already holds a rest value, or a worked record (`WORKED_OVERRIDE_TYPES`) the
 * correction would erase. It is `recordRangeOverrides`'s rule (admin-overrides.js), stated here so
 * the preview and the receipt name the days the save will change; the writer writes them only beside
 * at least one day of the booking itself, which the caller checks.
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
 * What an ABSENCE range does to the ALLOWANCE. An absence spends no leave, but over a day whose WORK earned a
 * day in lieu (a worked Boxing Day) it takes that day back, as leave does, and must say so.
 * No second copy of any rule: the writer's own dates (`rangeWriteDates`, `rangeSundayCorrections`),
 * `overridesAfterSave`, and `projectAlOverage` given NOTHING spent — so only a year whose allowance FALLS, or
 * whose counted leave rises, is checked.
 * `leftAlone`: the rest days holding a record the Calendar DOES show (RDW, leave), which the writer passes
 * over (`absenceHiddenDates`), named so the manager can deal with each.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member the team-member object; without it nothing is judged
 * @param {string} args.memberName the name, for the message
 * @param {Array<any>} args.overrides every override the page holds
 * @param {Map<string, any>|null} [args.ovByDate] the member's overrides in play, keyed by date
 * @param {string[]} args.dates every date the range covers
 * @param {boolean} [args.figuresUnchecked] the clerks' allowances are not known this visit: a day in lieu it
 *        takes back is warned about as unchecked (`projectAlOverage`; review, 1 Dec 2026 — the leave card did,
 *        this card did not)
 * @param {boolean} [args.figuresLastChecked] with it, the page holds the clerks' figures as last checked
 * @returns {{ writing: string[], lieuLost: string[], leftAlone: string[],
 *             overage: {over:number, projectedTotal:number, headline:string, detail:string}|null }}
 *   `writing` the dates recorded as absent; `lieuLost` those whose day in lieu goes, for the preview;
 *   `leftAlone` the days named as left as they are (above); `overage` the confirmation message, its
 *   detail naming the days in lieu, or null.
 */
export function projectAbsenceRange({ member, memberName, overrides, ovByDate = null, dates, figuresUnchecked = false, figuresLastChecked = false }) {
    if (!member || !Array.isArray(dates)) return { writing: [], lieuLost: [], leftAlone: [], overage: null };
    const ov = ovByDate ?? new Map();
    const absent = { type: 'sick', value: 'SICK' };
    const writing = rangeWriteDates({ type: absent.type, dates, memberObj: member, ovByDate: ov });
    const leftAlone = absenceHiddenDates({ dates, memberObj: member, ovByDate: ov });
    if (!writing.length) return { writing, lieuLost: [], leftAlone, overage: null };
    const writes = [...writing.map(date => ({ date, ...absent })),
        ...rangeSundayCorrections({ dates, memberObj: member, ovByDate: ov }).map(date => ({ date, type: 'correction', value: 'RD' }))];
    const lieuLost = writing.filter(date => lowersAllowance(member, date, ov, absent));
    const overage = projectAlOverage({ member, memberName, overrides, consuming: [],
        after: overridesAfterSave(overrides, { memberName, writes }), figuresUnchecked, figuresLastChecked });
    return { writing, lieuLost, leftAlone,
        overage: overage && lieuLost.length ? { ...overage, detail: `${lieuGoesWords(lieuLost, 'absent')} · ${overage.detail}` } : overage };
}

/**
 * How the range cards' previews name the days in lieu a booking takes back: Christmas Day and Boxing Day by
 * name, any other day by its date. Only a worked Boxing Day earns one (a Dispatcher's bank holidays do not:
 * al-contract.js), so the date is a fallback. `as` is what the day is recorded as: leave on the leave card,
 * absent on the Absence card.
 * @param {string[]} dates ISO dates, ascending @param {'leave'|'absent'} [as] @returns {string}
 */
export function lieuGoesWords(dates, as = 'leave') {
    const name = (/** @type {string} */ d) => d.endsWith('-12-25') ? 'Christmas Day' : d.endsWith('-12-26') ? 'Boxing Day'
        : parseISODate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    const names = dates.map(name);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
    return dates.length > 1
        ? `${list} recorded as ${as}, so the extra days of leave earned by working them are taken back`
        : `${list} recorded as ${as}, so the extra day of leave earned by working it is taken back`;
}

/**
 * The days a range preview names beside its headline that the headline does not count — "Also: 1 rest day not
 * counted; 1 Sunday shift set as a rest day (Sundays aren’t contracted)". A sentence after the range rather than a
 * bracket, because a part can carry a bracket of its own; empty when there is nothing to add. Upright, not italic
 * (5 Dec 2026): it is the longest sentence on either card, and a whole italic sentence on a phone is the hardest
 * line to read — the Spare note below it is kept upright for the same reason (admin-al.js). "Also:" marks it.
 * @param {string[]} parts @returns {string}
 */
export function alsoNote(parts) {
    const said = parts.filter(Boolean);
    return said.length ? `. Also: ${said.join('; ')}` : '';
}

/** The worked Sundays a range sets as rest days, as its preview names them; '' for none. @param {number} n @returns {string} */
export function sundayShiftWords(n) {
    return n ? `${n === 1 ? '1 Sunday shift set as a rest day' : `${n} Sunday shifts set as rest days`} (Sundays aren’t contracted)` : '';
}

/** @param {Record<string, string[]>} sets */
function _counts(sets) {
    return {
        asked: sets.asked.length, unanswered: sets.unanswered.length,
        consuming: sets.consuming.length, freeWritten: sets.freeWritten.length,
        skipped: sets.skipped.length, answeredFree: sets.answeredFree.length, christmas: sets.christmas.length,
        writing: sets.writing.length, lieuLost: sets.lieuLost.length, alreadyBooked: sets.alreadyBooked.length,
    };
}

/**
 * The overrides as they will stand once a save lands — what the ALLOWANCE is read from. A save can move the
 * allowance as well as spend it (a worked Boxing Day's day in lieu): costed against the allowance BEFORE the
 * save, a member with two days left could book two and end one over. The writes are added as the newest
 * records on their dates, so `shouldReplaceOverride` makes them winners as the real documents will be.
 * @param {Array<any>} overrides every override in play
 * @param {object} save
 * @param {string} save.memberName whose records the writes are
 * @param {Array<{date: string, type: string, value?: string, swapped?: boolean}>} [save.writes] what the save
 *        writes; `swapped` marks a rest day declared a swapped-in working day, as the writer reads it
 * @param {Iterable<string>} [save.deleteIds] the ids of the records it deletes
 * @returns {Array<any>}
 */
export function overridesAfterSave(overrides, { memberName, writes = [], deleteIds = [] }) {
    const gone = new Set(deleteIds);
    const kept = (overrides || []).filter(o => !(o && gone.has(o.id)));
    // AS THE WRITER WRITES THEM: what each replaced, a declared swap included, so leave over a swapped rest
    // day costs here as it will once saved, and a Spare week's four is spent here as the count will spend it.
    // The record each replaces is the day's winner before the save.
    /** @type {Map<string, any>} */ const before = new Map();
    for (const o of overrides || []) {
        if (o && o.memberName === memberName && o.date && shouldReplaceOverride(before.get(o.date), o)) before.set(o.date, o);
    }
    return [...kept, ...writes.map(w => writtenRecord(memberName, w, before.get(w.date)))];
}

/**
 * Would this save put the member over entitlement in any year it touches? Per calendar YEAR (a booking can
 * span New Year); returns the FIRST overage, or null.
 *
 * ONE PICTURE: every year is counted, and its allowance read, from `after` — the overrides as they will stand
 * once the save lands (`overridesAfterSave`). A Spare week spends its four in date order across saved and new
 * days alike, so adding the new days to the saved count would double-charge a week whose end was booked; the
 * after picture carries what each written day replaced, so its count IS the count the year will have.
 * **`consuming` is the caller's projection, not a re-derivation**: it names the years the save spends in, so
 * each surface warns about exactly what it will write.
 * A null entitlement skips the year and the write goes ahead: a bar against a figure the app does not have is
 * worse than none. Refusing to judge is not refusing to record.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member the team-member object
 * @param {string} args.memberName the name, for the message
 * @param {Array<any>} args.overrides every override the page holds — the picture BEFORE the save
 * @param {string[]} args.consuming the dates this save will charge
 * @param {Array<any>} args.after REQUIRED: the overrides as they will stand once the save lands
 *        (`overridesAfterSave`). The count and the ALLOWANCE are both read from these, because a save can move
 *        the allowance too — a worked Boxing Day's day in lieu comes and goes with the work — and a year whose
 *        allowance it lowers is checked even when nothing in that year is spent. Missing, the call THROWS
 *        rather than answering null: null means "no bar", so a caller that forgot it would let every
 *        over-allowance save through in silence, and a throw is found by the first test that drives the caller.
 * @param {boolean} [args.figuresUnchecked] the clerks' stored allowances could not be read, or have not
 *        arrived (admin-override-store.js → `allowanceFiguresState`), so the entitlement is the code's own.
 *        A save that fits it is then not passed in silence (review, 30 Nov 2026): a stored LOWER figure could
 *        have it over. A year whose counted leave RISES, or whose allowance FALLS, returns a warning that says
 *        the sheet could not be checked (`unchecked: true`, `over: 0`) — the safe side. A save that leaves every
 *        year as it was (a shift change, a day re-booked) still raises nothing, and a real overage is said as one.
 * @param {boolean} [args.figuresLastChecked] with `figuresUnchecked`: the page holds the clerks' figures as an
 *        earlier read gave them, and the latest could not refresh them (admin-override-store.js → 'stale'; external
 *        review of v27.70). The entitlement is then that last known figure, not the app's own, and the warning says so.
 * @returns {{over:number, projectedTotal:number, headline:string, detail:string, unchecked?: boolean}|null}
 */
export function projectAlOverage({ member, memberName, overrides, consuming, after, figuresUnchecked = false, figuresLastChecked = false }) {
    if (!member || !Array.isArray(consuming)) return null;
    if (!Array.isArray(after)) throw new TypeError('projectAlOverage: `after` (overridesAfterSave) is required');
    const counted = (/** @type {Array<any>} */ ovs, /** @type {string} */ y) => countedAlDates({ overrides: ovs, member, year: y }).size;
    const rises = (/** @type {string} */ y) => counted(after, y) > counted(overrides, y);
    // WHICH YEAR EACH DAY WILL SPEND. Its own — unless it is a January day already moved to
    // the year before, which a re-save carries forward (`nextLeaveYear`), so it is charged there.
    const winners = new Map(winningEntriesOfType(overrides, member.name, 'annual_leave').map(o => [o.date, o]));
    const yearFor = (/** @type {string} */ d) => String(carriedFrom(winners.get(d), d) ?? d.substring(0, 4));
    // A YEAR THIS SAVE SPENDS IN is judged only if its counted leave rises: re-saving days already booked
    // charges nothing, and a member already over must not be told the save "will be N days over" when it
    // uses no day at all. A year whose allowance the save lowers is added below whichever way its count went.
    const yearSet = new Set([...new Set(consuming.map(yearFor))].filter(rises));
    // …AND EVERY YEAR WHOSE ALLOWANCE THE SAVE LOWERS, spent in or not: deleting a worked Boxing Day can
    // leave a member over with nothing booked in the same save. LOWERS, not moves: recording the work RAISES
    // the allowance, and a save that spends nothing and leaves a member better off must not tell them they
    // will be "1 day over". A year this save spends in is checked above whichever way its allowance went. A
    // changed record touches every year it can reach: its own, and for a Boxing Day the NEXT year too, whose
    // allowance holds that day's lieu (owner, 15 Nov 2026) — AND THE REST OF THE CHAIN (`allowanceYearsReached`):
    // December leave that moves one year's day in lieu back can take a day from the year after next (admin
    // audit, 16 Dec 2026: a day booked in December 2028 left 2030 one over, and no bar was raised).
    const before = new Set(overrides), later = new Set(after);
    const changed = [
        ...after.filter(o => o && o.memberName === member.name && !before.has(o)),
        ...overrides.filter(o => o && o.memberName === member.name && !later.has(o)),
    ];
    for (const y of allowanceYearsReached(member, changed.map(o => String(o.date)), [overrides, after]).map(String)) {
        const was = entitlementFor(member, y, overrides), now = entitlementFor(member, y, after);
        if (was !== null && now !== null && now < was) yearSet.add(y);
    }
    // …AND EVERY YEAR WHOSE COUNTED LEAVE RISES, booked in or not. A Spare week spends its four in date
    // order, so removing a December day of a week over New Year moves a charge onto a January day:
    // nothing is booked in that year and its allowance is unchanged, yet it can go over. So each year a
    // changed record's Spare week reaches is counted before and after the save.
    for (const y of new Set(changed.flatMap(o => spareWeekDays(String(o.date)).map(d => d.substring(0, 4))))) {
        if (rises(y)) yearSet.add(y);
    }
    /** @type {{over:number, projectedTotal:number, headline:string, detail:string, unchecked: boolean}|null} */
    let unchecked = null;
    for (const yearStr of [...yearSet].sort()) {
        const entitlement = entitlementFor(member, yearStr, after);
        if (entitlement === null) continue;
        // The year's count as it will stand — the whole figure, so nothing is added to it.
        const existingALDates = countedAlDates({ overrides: after, member, year: yearStr });
        const overage = projectAnnualLeaveOverage({ name: memberName, year: yearStr, existingALDates, newALDates: [], entitlement });
        if (overage) return overage;
        // FIGURES NOT CHECKED (`figuresUnchecked`, above): the first year this save takes from, or whose allowance
        // it lowers, is warned about — unless a later year is over outright, which is said first.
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
 * The over-allowance answer for a booking `projectAlBooking` has projected: its `consuming` days, costed against
 * the overrides as the save leaves them (`overridesAfterSave` of its `writes`, each with the day it replaced).
 * The leave card's ONE composition (admin-al.js `overageFor`), held here so its tests run the composition the
 * card runs rather than a copy of it: leave over a worked Boxing Day takes back its day in lieu, so the same
 * booking can fit before the save and not after.
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member the team-member object
 * @param {string} args.memberName the name the records are filed under, and the message's
 * @param {Array<any>} args.overrides every override the page holds — the picture BEFORE the save
 * @param {{ consuming: string[], writes: any[] }} args.projection `projectAlBooking`'s answer for the booking
 * @param {boolean} [args.figuresUnchecked] as `projectAlOverage`
 * @param {boolean} [args.figuresLastChecked] as `projectAlOverage`
 * @returns {ReturnType<typeof projectAlOverage>}
 */
export function bookingOverage({ member, memberName, overrides, projection, figuresUnchecked = false, figuresLastChecked = false }) {
    return projectAlOverage({ member, memberName, overrides, consuming: projection.consuming,
        after: overridesAfterSave(overrides, { memberName, writes: projection.writes }), figuresUnchecked, figuresLastChecked });
}

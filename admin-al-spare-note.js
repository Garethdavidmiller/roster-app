// @ts-check
// admin-al-spare-note.js — the one sentence the AL booking preview says about Spare days. Its own module, with no
// Firebase, so a test can read the wording.
//
// ── What it may say (owner decisions) ──
// · A Spare day costs exactly ONE day of leave, whatever the shift turns out to be. Never "a shift over seven hours
//   may use more than 1 AL day": the app and the depot's workbook both charge whole dates.
// · The one exception: a Spare WEEK never costs more than four days. A booking holding more Spare days than its weeks
//   charge is told the cap and the true figure (`charged`, from the booking's own projection), never "each still uses
//   1 day".
// · A Spare turn saved on a base REST day costs nothing, like leave over RDW, so `spareDaysOf` leaves it out.
// · It is INFORMATION, not a warning: it says what Spare means and closes the entitlement question. So it carries 📋,
//   the Spare badge, and never ⚠.
// · Third person: a manager books for somebody else from this same card, so never "you're on standby".
//
// ── Two different questions about a day ──
// · Is it STILL Spare? Read from the record first, the base roster only when the record says nothing about the
//   contract (`spareUnderneath`): the roster upload may since have given the day its shift.
// · Is it in a Spare WEEK? The week as ROSTERED (owner decision), assigned days included (`rosteredSpareDay`). The
//   cap sentence counts these, or it would contradict the headline; and a booking whose days are ALL assigned still
//   says when the cap frees one, so "recorded at no cost" has its reason.

import { costsWithoutSpareCap, spareUnderneath, rosteredSpareDay, spareWeekDays, SPARE_WEEK_MAX_DAYS } from './al-entitlement.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** @typedef {{ days: number, weeks?: number, held?: number }} SpareWeek  the booking's days in a Spare week (`spareShiftNote`) */

/**
 * The booking's Spare days, counted: `spare` still Spare, `inWeek` in a Spare week as rostered, `held` of those
 * already on leave, `fresh` new.
 * @typedef {{ spare: number, inWeek: number, held: number, fresh: number, several: boolean, oneDay: boolean }} SpareTally
 */

/** @param {number} spareCount @param {number} totalDays @param {SpareWeek|null} week @returns {SpareTally} */
function countSpare(spareCount, totalDays, week) {
    const spare = Number.isFinite(spareCount) && spareCount > 0 ? spareCount : 0;
    const inWeek = week && Number.isFinite(week.days) ? Math.max(week.days, spare) : spare;
    // Days already booked are not charged again and the headline counts them apart, so the note's figure is the NEW
    // days'.
    const held = week && Number.isFinite(week.held) && Number(week.held) > 0 ? Math.min(Number(week.held), inWeek) : 0;
    return { spare, inWeek, held, fresh: inWeek - held, several: (week?.weeks ?? 1) > 1, oneDay: totalDays === 1 };
}

/**
 * What the days ARE: Spare while their shift is unassigned; otherwise days OF a Spare week, which still count among
 * its four (owner decision).
 * @param {SpareTally} t
 */
function whatTheyAre({ spare, inWeek, several, oneDay }) {
    const MEANING = 'on standby, with the shift not yet assigned';
    if (spare === 1) return `${oneDay ? 'This is a Spare day' : '1 of these days is a Spare day'} — ${MEANING}.`;
    if (spare > 1) return `${spare} of these days are Spare days — ${MEANING}.`;
    if (inWeek === 1) return `${oneDay ? 'This day is' : '1 of these days is'} in a Spare week, with its shift since assigned.`;
    return `${inWeek} of these days are in ${several ? 'Spare weeks' : 'a Spare week'}, with their shifts since assigned.`;
}

/**
 * Owner decision: a Spare week uses at most four, so the note says the cap and the true figure.
 * @param {SpareTally} t @param {number} charged
 */
function capSentence({ spare, inWeek, held, fresh, several }, charged) {
    const cap = `A Spare week uses at most ${SPARE_WEEK_MAX_DAYS} days of annual leave`;
    if (inWeek === 1) return `${cap}, and this week’s ${SPARE_WEEK_MAX_DAYS} are already booked, so it uses none.`;
    const uses = charged === 0 ? 'none' : `${charged} day${charged === 1 ? '' : 's'}`;
    // Not all charged although four or fewer, or some already booked: earlier bookings spent the rest of the four.
    // Say so, or a lower figure with no reason reads like a mistake.
    const why = held || inWeek <= SPARE_WEEK_MAX_DAYS ? `, counting the days already booked ${several ? 'in those weeks' : 'that week'}` : '';
    // Name whose figure it is: the new days' when some are already booked, the week's when assigned days are counted,
    // else "they" for the days just named.
    const who = held ? (fresh === 1 ? 'the new day uses' : `the ${fresh} new days use`)
        : spare === 0 || spare === inWeek ? 'they use' : `the ${inWeek} days booked in ${several ? 'those weeks' : 'that week'} use`;
    return `${cap}${why}, so ${who} ${uses}.`;
}

/**
 * The Spare-day line for the AL booking preview, or `''` when there is nothing to say.
 *
 * @param {number} spareCount booked days that are Spare and cost a day (`spareDaysOf`)
 * @param {number} totalDays days the booking covers: a one-day booking says "This is…"
 * @param {number} [charged] how many of the NEW Spare-week days the booking charges, on balance (`projectAlBooking`);
 *   omitted, all
 * @param {SpareWeek|null} [week] the booking's days in a Spare week as ROSTERED (`spareWeekDaysOf`) plus any Spare
 *   turn saved on a working day, the weeks they span, and how many already hold leave (`held`). Omitted, the Spare
 *   days alone
 * @returns {string} plain text, no markup
 */
export function spareShiftNote(spareCount, totalDays, charged = spareCount, week = null) {
    const t = countSpare(spareCount, totalDays, week);
    if (t.inWeek < 1) return '';
    const says = (/** @type {string} */ cost) => `📋 ${whatTheyAre(t)} ${cost}`;
    if (t.fresh && Number.isFinite(charged) && charged < t.fresh) return says(capSentence(t, charged));
    if (t.spare < 1) return '';
    // All already booked: "It still uses 1 day" would contradict the headline's "No days".
    if (!t.fresh) return says(t.held === 1 ? 'It is already booked, so booking it again uses no more annual leave.'
        : 'They are already booked, so booking them again uses no more annual leave.');
    // Never omit or soften the cost: it is the question the note exists to close.
    return says(`${t.spare === 1 ? 'It' : 'Each'} still uses 1 day of annual leave.`);
}

/**
 * The booked days that are STILL Spare and would COST a day of leave on their own: never a Sunday, 25/26 December or
 * a Spare turn on a base rest day (owner decision). `costsWithoutSpareCap`, because a day past its week's four is
 * still a Spare day booked; the projection applies the cap.
 * @param {TeamMember|null|undefined} memberObj @param {string[]} dates ISO `YYYY-MM-DD` @param {Map<string, any>|null} ovByDate the member's overrides keyed by date
 * @returns {string[]}
 */
export function spareDaysOf(memberObj, dates, ovByDate) {
    if (!memberObj) return [];
    // Reads what a record replaced, so leave over a Spare day still counts as Spare and an assigned day does not.
    return dates.filter(d => costsWithoutSpareCap(memberObj, d, ovByDate) && spareUnderneath(memberObj, d, ovByDate));
}

/**
 * The booking's days the Spare week's cap COUNTS: every costing day of a Spare week as the base roster has it,
 * assigned or not (owner decision), and how many weeks they span.
 * @param {TeamMember|null|undefined} memberObj @param {string[]} dates @param {Map<string, any>|null} ovByDate
 * @returns {{ dates: string[], weeks: number }}
 */
export function spareWeekDaysOf(memberObj, dates, ovByDate) {
    if (!memberObj) return { dates: [], weeks: 0 };
    const inWeek = dates.filter(d => costsWithoutSpareCap(memberObj, d, ovByDate) && rosteredSpareDay(memberObj, d));
    return { dates: inWeek, weeks: new Set(inWeek.map(d => spareWeekDays(d)[0])).size };
}

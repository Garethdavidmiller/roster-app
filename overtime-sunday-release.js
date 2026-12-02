// @ts-check
// overtime-sunday-release.js — asking to be taken off a Sunday you are ROSTERED to work.
//
// ── WHY THIS IS ITS OWN MODULE ─────────────────────────────────────────────────────────────────
//
// Every other rule on the Overtime page is about OVERTIME — extra work offered. This one is about CONTRACTED work, and
// it is a REQUEST, which nothing else here is. Two subjects in one file is how `overtime-format.js` grew to a thousand
// lines.
//
// ── THE GAP IT CLOSES ──────────────────────────────────────────────────────────────────────────
//
// Sundays are uncontracted for every grade, so leave and absence cannot be written on one (`SUNDAY_FORBIDDEN_TYPES`,
// override-utils.js) — rightly, so a Sunday never costs a day not owed. The consequence: "this person was away for
// their Sunday duty", which the depot's leave workbook states as free text (52 of its 75 tagged Sundays), had no
// representation in the app. Rather than a new non-entitlement absence type, the owner's answer: the member ASKS,
// through the form they already fill in for that week, and the roster team decides — the fact lands where it is acted
// on.
//
// ── WHAT IT MUST NEVER DO ──────────────────────────────────────────────────────────────────────
//
// Grant anything. It writes no override, changes no roster and consumes no annual leave, and no surface may word it as
// agreed — invariant 14 in `docs/OVERTIME_AVAILABILITY.md`; the wording below is the whole of the app's promise about
// it.

import { isSunday } from './roster-data.js';

/**
 * Whether this day may ask to be taken off a ROSTERED SUNDAY (owner). Not a mode competing with the others: it rides
 * beside them, so a member unavailable for overtime all week can ask to come off their Sunday without the two answers
 * fighting.
 *
 * THREE CONDITIONS, AND THE THIRD IS THE ONE THAT MATTERS:
 *
 *   1. It is a SUNDAY (uncontracted, which is why leave cannot be recorded on one).
 *   2. The member is ROSTERED TO WORK it — nothing to be taken off a rest day.
 *   3. **The roster for that day is KNOWN.** A null context is a failed read, and an unknown override state is never
 *      presented as a plausible base roster: offering here invites asking to be released from a duty that may not exist
 *      — as offering "Available after 15:00" anchored to an unreadable shift would.
 *
 * Withholding on unknown is the direction every other unknown resolves on this page.
 * @param {string} date ISO `YYYY-MM-DD`
 * @param {{isRest?: boolean}|null} ctx the day's roster context, or null when it could not be read
 * @returns {boolean}
 */
export function offersSundayRelease(date, ctx) {
    if (!isSunday(date)) return false;
    if (!ctx) return false;
    return ctx.isRest !== true;   // read, and nothing said rest: rostered
}

/**
 * What a member is told once they have asked; pure, so the wording is pinned. **It must never read as granted**
 * (invariant 14): the request changes no roster, and the answer reaches the member on the roster itself. So it states
 * what was asked and who decides, and promises no status to check back on — there is none, by decision (owner, 14 Sep
 * 2026).
 */
export const SUNDAY_RELEASE_ASKED = 'Asked to come off this Sunday — the roster team will decide.';

/** The control's own label, in the same voice. */
export const SUNDAY_RELEASE_LABEL = 'Ask to be taken off this Sunday';

/**
 * How the REVIEWER sees it, beside that member's answer for the day. Not merged into `answerCopy`: invariant 1 forbids
 * collapsing two different answers, and this is a second, independent thing the member said about the day.
 * @param {import('./overtime-format.js').OvertimeDay|null|undefined} day one normalised day answer
 */
export function releaseRequestLine(day) {
    return day?.releaseRequested === true ? 'Asked to come off this Sunday' : '';
}

// @ts-check
// roster-roles.js — A MEMBER'S GRADE ON A DATE. Pure: no imports, no DOM, nothing stored.
//
// `role` on a `teamMembers` entry is the grade NOW, and every list reads it as that. `roleHistory` records the grades
// held BEFORE it, each with the LAST day it applied (`until`, midnight local, inclusive), oldest first:
//
//     role: 'CES', roleHistory: [{ role: 'CEA', until: new Date(2026, 10, 21) }]
//
// is a CEA up to and including Saturday 21 November 2026 and a CES from the Sunday. This module is the one reader of
// the pair. The Pay Calculator asks it because a promotion is released days before it starts, so pricing by `role`
// alone would reprice the periods worked before it at the new grade's rates. The leave allowance asks it for the grade
// that decides a YEAR (`allowanceRole`, al-contract.js — owner decision).
//
// A grade is not carried on `rosterChanges`: a change of grade and a change of line are different facts.
//
// OPERATIONS_REFERENCE.md → "A member changes grade" is the procedure. Never delete a `roleHistory` entry: without it
// the member reads as the new grade on every day they have worked.

/** A calendar day as one comparable number (yyyymmdd), read from the Date's LOCAL fields. @param {Date} d */
export function dayNumber(d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }

/** Whole LOCAL calendar days from `a` to `b`, both inclusive, whatever hour each holds and whatever the clocks did
 *  between. @param {Date} a @param {Date} b */
export function daysInclusive(a, b) {
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
        - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000) + 1;
}

/**
 * The member's grade (`role`) on a date: the `roleHistory` entry with the earliest `until` on or after the date, else
 * the current `role`. Order-independent, so an entry authored out of order cannot answer for the wrong days.
 * @param {import('./roster-data.js').TeamMember|null|undefined} member
 * @param {Date} date
 * @returns {string|undefined}  'CEA' | 'CES' | 'Dispatcher' | 'Management' | 'Other Staff' (undefined without a member)
 */
export function roleOn(member, date) {
    if (!member) return undefined;
    const day = dayNumber(date);
    /** @type {{ until: number, role: string }|null} */
    let best = null;
    for (const held of member.roleHistory || []) {
        const until = dayNumber(held.until);
        if (day <= until && (best === null || until < best.until)) best = { until, role: held.role };
    }
    return best ? best.role : member.role;
}

/**
 * The member's grades over an INCLUSIVE span of days, in order, each with how many days it covers. A 28-day pay period
 * that starts a week before a promotion is `[{ role: 'CEA', days: 7 }, { role: 'CES', days: 21 }]`. An end before the
 * start is `[]`.
 * @param {import('./roster-data.js').TeamMember|null|undefined} member
 * @param {Date} start  first day (inclusive)
 * @param {Date} end    last day (inclusive)
 * @returns {{ role: string|undefined, days: number }[]}
 */
export function rolesInRange(member, start, end) {
    /** @type {{ role: string|undefined, days: number }[]} */
    const out = [];
    const last = dayNumber(end);
    let d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    // STRETCH BY STRETCH, not day by day: a grade can only change the day after an `until`. The Pay Calculator asks
    // this of some seventy payslips on every keystroke, so walking their days is slow.
    while (dayNumber(d) <= last) {
        const day = dayNumber(d), role = roleOn(member, d);
        let to = end;
        for (const held of member?.roleHistory || []) {
            const until = dayNumber(held.until);
            if (day <= until && until < dayNumber(to)) to = held.until;
        }
        const days = daysInclusive(d, to);
        const tail = out[out.length - 1];
        if (tail && tail.role === role) tail.days += days;
        else out.push({ role, days });
        d = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
    }
    return out;
}

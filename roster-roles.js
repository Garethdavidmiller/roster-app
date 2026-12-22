// @ts-check
// ============================================
// A MEMBER'S GRADE ON A DATE
// ============================================
//
// `role` on a `teamMembers` entry is the grade NOW. Every list reads it as that — the pickers, Team Week, the
// roster import's name lists — so a change of grade reaches them with the release that makes it.
// `roleHistory` records the grades held BEFORE it, each with the LAST day it applied (`until`, midnight
// local, inclusive), oldest first:
//
//     role: 'CES', roleHistory: [{ role: 'CEA', until: new Date(2026, 10, 21) }]
//
// is a CEA up to and including Saturday 21 November 2026 and a CES from the Sunday. This module is the one
// reader of the pair. Its caller is the Pay Calculator, the one surface that must know the grade on a DAY
// rather than now: a promotion is released days before it starts, so pricing by `role` alone would reprice
// the periods worked before it at the new grade's rates. The leave allowance asks it too, for the grade that
// decides a YEAR (`allowanceRole`, al-contract.js — owner decision).
//
// A grade is not carried on `rosterChanges`, because a change of grade and a change of line are different
// facts: most line moves change no grade, and a CEA promoted on a fixed pattern changes grade without moving
// line.
//
// A rule tested on its own, so not in roster-data.js beside `resolveMemberRoster`. Pure: no imports, no DOM,
// nothing stored. OPERATIONS_REFERENCE.md → "A member changes grade" is the procedure; never delete a
// `roleHistory` entry, for the reason a `rosterChanges` entry is never deleted — without it the member reads
// as the new grade on every day they have worked.

/** A calendar day as one comparable number (yyyymmdd), read from the Date's LOCAL fields. @param {Date} d */
export function dayNumber(d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }

/**
 * The member's grade (`role`) on a date: the `roleHistory` entry with the earliest `until` on or after
 * the date, else the current `role`. Order-independent, like `resolveMemberRoster`, so an entry
 * authored out of order cannot answer for the wrong days (the data test still requires oldest first).
 * @param {import('./roster-data.js').TeamMember|null|undefined} member  teamMembers entry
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
 * The member's grades over an INCLUSIVE span of days, in order, each with how many days it covers.
 * A 28-day pay period that starts a week before a promotion is `[{ role: 'CEA', days: 7 },
 * { role: 'CES', days: 21 }]`. Consecutive days on one grade are one entry, so a span with no change
 * of grade is a single entry whatever its length. An end before the start is `[]`.
 * @param {import('./roster-data.js').TeamMember|null|undefined} member  teamMembers entry
 * @param {Date} start  first day (inclusive)
 * @param {Date} end    last day (inclusive)
 * @returns {{ role: string|undefined, days: number }[]}
 */
export function rolesInRange(member, start, end) {
    /** @type {{ role: string|undefined, days: number }[]} */
    const out = [];
    const last = dayNumber(end);
    let d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    // STRETCH BY STRETCH, not day by day: a grade can only change the day after an `until`, so each step goes to the
    // next one. The Pay Calculator asks this of some seventy payslips on every keystroke, and walking their days was
    // the largest single cost of one (22 Dec 2026).
    while (dayNumber(d) <= last) {
        const day = dayNumber(d), role = roleOn(member, d);
        let to = end;
        for (const held of member?.roleHistory || []) {
            const until = dayNumber(held.until);
            if (day <= until && until < dayNumber(to)) to = held.until;
        }
        const days = Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate())
            - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000) + 1;
        const tail = out[out.length - 1];
        if (tail && tail.role === role) tail.days += days;
        else out.push({ role, days });
        d = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
    }
    return out;
}

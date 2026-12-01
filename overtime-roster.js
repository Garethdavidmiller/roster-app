// @ts-check
/**
 * overtime-roster.js — what a member is actually rostered to do on each day of an Overtime week.
 *
 * Owns the bounded override read for a window's seven dates — a member's own (`loadRosterContext`) or every
 * participant's for a reviewer (`loadRosterForMembers`) — and the honest answer about it: `authoritative` or
 * `error`. Does NOT own the override→display LADDER: `resolveEffectiveShift` (`override-utils.js`) with
 * Christmas leave on top (`resolveDayShift`, christmas-leave.js), the resolution the calendar renderer, Team
 * View and the month legend share — reimplementing it is how those three once drifted apart.
 *
 * ── WHY THIS IS NOT THE CALENDAR'S FETCHER ──────────────────────────────────────────────────────
 *
 * `calendar-overrides.js` holds PROCESS-WIDE mutable state — a month cache, a fetched-month claim set, an
 * access gate that defaults CLOSED — none of it this page's; and its `reconcileRangeIntoCache` is
 * AUTHORITATIVE for its range, evicting keys its snapshot omits. A second authoritative reconciler racing it
 * is the old Team View bug, where a staler read wiped overrides the calendar had just loaded.
 *
 * So this module reads its own seven dates and keeps its own answer, sharing the Calendar's RULES — the
 * per-day winner (`collectOverrideRecords` + `shouldReplaceOverride`), the start-date guard and the display
 * ladder — so a day here is the day the Calendar shows. Not the four knowledge states: a read here is
 * `authoritative` or `error`, because options built on a possibly stale roster get submitted.
 *
 * ── THE INVARIANT ───────────────────────────────────────────────────────────────────────────────
 *
 *   An unknown override state must never be presented as a plausible base roster.
 *
 * The base roster is computed locally, so it can always be drawn instantly — and it is WRONG for anybody with
 * leave, an absence, a changed shift or an RDW. Here the form OFFERS OPTIONS derived from it ("Available
 * after 15:00"), so a wrong base roster puts a time the member never works into a declaration they submit.
 */

import { db, COLLECTIONS, collection, query, where, getDocs } from './firebase-client.js';
import { teamMembers, getBaseShift, isSunday, parseISODate } from './roster-data.js';
import { isRestShift, collectOverrideRecords, shouldReplaceOverride, isBeforeMemberStart, isChristmasOrBoxingDay } from './override-utils.js';
import { isChristmasLeaveDay, resolveDayShift } from './christmas-leave.js';
import { shiftSpanMinutes } from './overtime-format.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** @typedef {'authoritative'|'error'} RosterKnowledge */
/** @typedef {{ shift: string, isRest: boolean, hasTime: boolean, overnight: boolean, start: string, end: string, rosteredMinutes: number|null, permanentShift?: string }} DayContext */

/** A worked shift, as the app stores it. */
const SHIFT_RANGE_RE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Read one member's effective roster across the seven dates of a window. `knowledge: 'error'` on ANY failure,
 * partial reads included — no `cached` state, because the options it would generate get submitted.
 * @param {string} memberName
 * @param {string[]} dates the window's seven Sunday→Saturday dates
 * @returns {Promise<{ knowledge: RosterKnowledge, byDate: Record<string, DayContext> }>}
 */
export async function loadRosterContext(memberName, dates) {
    const member = teamMembers.find(m => m.name === memberName);
    if (!member || !dates?.length) return { knowledge: 'error', byDate: {} };

    /** @type {Record<string, any>} */
    let overrides = {};
    try {
        // `in` caps at 30 values and a week is 7, so one query covers it. Scoped to this member: a wider
        // query returns colleagues' leave to a client with no business holding it. The rules let any member
        // read every override, so dropping the clause SUCCEEDS — and `overrides` is keyed by date alone, so a
        // colleague's duty would anchor the options this member submits.
        const snap = await getDocs(query(
            collection(db, COLLECTIONS.overrides),
            where('memberName', '==', memberName),
            where('date', 'in', dates),
        ));
        // THE DEVICE'S CACHE IS NOT THE SERVER: with the persistent cache an unreachable server does not
        // throw — the cache answers, possibly with nothing for a week it never read: a swallowed failure
        // wearing a success.
        if (snap?.metadata?.fromCache) return { knowledge: 'error', byDate: {} };
        // ONE WINNER PER DAY, THE CALENDAR'S. A manual record and a roster import for one day coexist by
        // design; keeping whichever came LAST hung the answer on a random document id. So the Calendar's
        // pipeline: `collectOverrideRecords` (shared validation), then `shouldReplaceOverride` per day, as
        // `reconcileRangeIntoCache` picks its winners.
        for (const { date, record } of collectOverrideRecords(snap)) {
            if (shouldReplaceOverride(overrides[date], record)) overrides[date] = record;
        }
    } catch (_) {
        return { knowledge: 'error', byDate: {} };
    }

    return { knowledge: 'authoritative', byDate: resolveWeek(member, dates, overrides) };
}

/**
 * The whole week for EVERY participant — the reviewer's side of the same question.
 *
 * ── WHY THIS IS NOT A LOOP OVER THE ONE ABOVE ───────────────────────────────────────────────────
 *
 * Per member it would be ~50 round trips to paint a week. `in` caps at 30 values and a week is 7 dates, so
 * ONE query over the dates returns every override needed; the base roster is computed locally.
 *
 * Dropping the `memberName` filter is a widening that is right HERE and nowhere else: the caller is a
 * reviewer, whose rules grant the whole collection and whose job is the team's week. The member's loader
 * keeps its filter, so this must never be called from that side.
 *
 * `knowledge: 'error'` on any failure, as above: a half-read roster beside availability lets a clerk ring
 * somebody whose shift they cannot see.
 * @param {string[]} memberNames
 * @param {string[]} dates the window's seven Sunday→Saturday dates
 * @returns {Promise<{ knowledge: RosterKnowledge, byMember: Record<string, Record<string, DayContext>> }>}
 */
export async function loadRosterForMembers(memberNames, dates) {
    if (!memberNames?.length || !dates?.length) return { knowledge: 'error', byMember: {} };

    /** @type {Record<string, Record<string, any>>} */
    const byName = {};
    try {
        const snap = await getDocs(query(
            collection(db, COLLECTIONS.overrides),
            where('date', 'in', dates),
        ));
        if (snap?.metadata?.fromCache) return { knowledge: 'error', byMember: {} };   // as above
        // The same winner per member and day as the loader above — and as the Calendar.
        for (const { memberName, date, record } of collectOverrideRecords(snap)) {
            const days = (byName[memberName] ||= {});
            if (shouldReplaceOverride(days[date], record)) days[date] = record;
        }
    } catch (_) {
        return { knowledge: 'error', byMember: {} };
    }

    /** @type {Record<string, Record<string, DayContext>>} */
    const byMember = {};
    for (const name of memberNames) {
        const member = teamMembers.find(m => m.name === name);
        // A participant this client's roster does not know (renamed, or left since the freeze) gets
        // NO entry rather than a fabricated one — `rosterBadge(null)` then says so on the row.
        if (member) byMember[name] = resolveWeek(member, dates, byName[name] || {});
    }
    return { knowledge: 'authoritative', byMember };
}

/**
 * One member's seven days, resolved through the shared override→display ladder — the single place (member,
 * date, override) becomes a DayContext, so the member's form and the reviewer's workspace cannot disagree
 * about what somebody is rostered to do.
 * @param {TeamMember} member @param {string[]} dates @param {Record<string, any>} overrides
 * @returns {Record<string, DayContext>}
 */
function resolveWeek(member, dates, overrides) {
    /** @type {Record<string, DayContext>} */
    const byDate = {};
    for (const date of dates) {
        // `getBaseShift` takes a DATE, not an ISO string — the string silently skips the Christmas rule and
        // mis-keys the lookup, on exactly the weeks that matter most. `parseISODate` is the app's
        // noon-anchored (DST-safe) parse.
        const day = parseISODate(date);
        const base = getBaseShift(member, day);
        // Before the member started there is no roster at all: `getBaseShift` already says rest,
        // and a record must not undo it — the guard the Calendar, Team Week and the legend apply.
        const override = isBeforeMemberStart(member, day) ? null : (overrides[date] || null);
        const eff = resolveDayShift(override, base, isSunday(date), isChristmasLeaveDay(member, day), isChristmasOrBoxingDay(date));
        // An override's hours slot (an RDW time, an Other day's actual times) is more specific than the shift
        // value, so it wins when present — the calendar's precedence.
        const timed = SHIFT_RANGE_RE.test(eff.rdwTime) ? eff.rdwTime
            : (SHIFT_RANGE_RE.test(eff.shift) ? eff.shift : '');
        const [start, end] = timed ? timed.split('-') : ['', ''];
        byDate[date] = {
            shift: eff.shift,
            isRest: isRestShift(eff.shift),
            hasTime: !!timed,
            // A duty crossing midnight (dispatcher turns, 22:00–07:00 and the late ones). `end` names the
            // NEXT morning, so anchored offers built from it are wrong on this day; `modesFor`
            // (overtime-format.js) withholds them when this is set.
            overnight: !!timed && end < start,
            start,
            end,
            // How long the day's EFFECTIVE duty runs, a timed RDW (extra already agreed) included.
            // `offersFullTwelve` (overtime-format.js) withholds the 12-hour tick when it reaches 720; no
            // times is 0, not null — "rostered nothing" is a known length, null is reserved for an unreadable
            // roster.
            rosteredMinutes: timed ? shiftSpanMinutes(start, end) : 0,
            // The member's fixed kind, so the badge names it as the Calendar does (whole-app review, 24 Nov 2026).
            ...(member.permanentShift ? { permanentShift: member.permanentShift } : {}),
        };
    }
    return byDate;
}

// `modesFor` lives in overtime-format.js: this module imports the Firebase SDK, so the rule was unreachable
// from a Node test, and its untested branch was wrong (an overnight dispatcher duty offered anchors the
// server refuses).

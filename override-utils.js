// @ts-check
// override-utils.js — Override priority, member-start and shift-classification helpers. Pure: no DOM, no
// Firestore. The Other-day grammar and `isRestShift` (other-day.js) are re-exported here.

import { isSunday } from './date-format.js';
import { isClockTime } from './clock-input.js';   // the entry control's boxes are text
import { isValidLeaveYear } from './leave-year.js';   // which year's allowance a January leave day is
import { isRestShift, OTHER_FLAVOURS, isOtherValue, parseOtherValue } from './other-day.js';
export { nextLeaveYear } from './leave-year.js';      // beside its sibling `nextReplacedType`: what a rewrite carries
export {
    isRestShift, OTHER_FLAVOURS, OTHER_RDW_DEFAULT_MINS, OTHER_DAY_KINDS, isOtherValue, parseOtherValue, composeOtherValue, resolveOtherPay,
    CLOCK_RANGE,
} from './other-day.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * Retired override types. No record has them (DATA_MODEL.md), but THE NAMES SURVIVE AS A HISTORIC `replacedType` on
 * leave and absences and decide whether that leave cost a day (`contractEvidence`), so the sets below still classify
 * them and firestore.rules accepts them. Dropping them would quietly move balances.
 */
export const LEGACY_OVERRIDE_TYPES = Object.freeze(['allocated', 'overtime', 'swap']);

/**
 * The override types that put CONTRACTED work on a day. `rdw` IS DELIBERATELY ABSENT: for ANNUAL LEAVE it is the
 * opposite of `shift` — `shift` on a base rest day is a SWAP (leave there costs a day), `rdw` is VOLUNTARY OVERTIME
 * (declining it is not leave). Never reuse `WORKED_OVERRIDE_TYPES` (admin-shift-types.js: "is somebody at work?") here.
 */
export const CONTRACTED_WORK_TYPES = new Set([
    'shift', 'spare_shift', 'other',  // the last two only on a ROSTERED day
    'allocated', 'swap',              // retired
]);

/** Work a member VOLUNTEERED for. Declining it is not leave. Owner decision (VAL-AL-001): leave reaches a rest day only
 *  over a SWAP. Kept because falling through to the base roster would charge a day for declining overtime. */
export const VOLUNTARY_WORK_TYPES = new Set(['rdw', 'overtime']);

/**
 * Was the member CONTRACTED to work the day this override describes? The one home of the swap-vs-overtime distinction.
 * AN OTHER DAY OR A SPARE TURN ON A BASE REST DAY IS NOT CONTRACTED (owner decision: "Free, like plain RDW"), so leave
 * over it is free; only its TYPE survives leave, so the base roster is the witness.
 * @param {{type?:string, value?:string}|null|undefined} ov
 * @param {string} [baseShift] the day's base shift; the leave paths and the roster review pass it. Without one both count
 * @returns {boolean|null} null when `ov` carries no usable information: the caller must then fall back to the base
 *          roster rather than treat "unknown" as "no".
 */
export function isContractedWorkOverride(ov, baseShift) {
    if (!ov || !ov.type) return null;
    if (isRestShift(ov.value || '')) return false;          // a rest VALUE is not work whatever its type
    // By TYPE ALONE: a `correction`'s value is absent when it is reconstructed from a `replacedType`, and reading it
    // would charge a swapped-OUT day's AL.
    if (ov.type === 'correction') return false;
    if (CONTRACTED_WORK_TYPES.has(ov.type)) return !((ov.type === 'other' || ov.type === 'spare_shift') && isRestShift(baseShift ?? ''));
    if (VOLUNTARY_WORK_TYPES.has(ov.type)) return false;
    // `sick`, `annual_leave` and anything unrecognised say nothing about a contract, so the base roster decides.
    // Returning false would make leave over an absence on a working day silently stop costing a day.
    return null;
}

/**
 * The override whose TYPE answers "was the member contracted?": for Annual Leave or an absence, what they REPLACED
 * (`replacedType`); otherwise itself.
 * @param {{type?:string, value?:string, replacedType?:string|null}|null|undefined} ov
 * @returns {{type?:string, value?:string}|null} pass to `isContractedWorkOverride`
 */
export function contractEvidence(ov) {
    if (!ov || !ov.type) return null;
    if (ov.type === 'annual_leave') return ov.replacedType ? { type: ov.replacedType } : null;
    if (ov.replacedType && isContractedWorkOverride({ type: ov.type }) === null) return { type: ov.replacedType };
    return ov;
}

/**
 * Display-suppression rule (CLAUDE.md "Sundays are non-contracted", layer 5) — SINGLE SOURCE for the calendar renderer,
 * Team Week View and month legend. True when an override must NOT replace the base shift: `sick` on a rest-day base
 * (unless it replaced contracted work), any Sunday, or 25/26 December, where the day goes back to leave or rest (owner); `annual_leave` / `other` on any Sunday (legacy data);
 * `spare_shift` and `other` on 25/26 December in any year (owner decision). `rdw`, `correction` and `shift` never.
 * Takes booleans, not the date, so this module needs no roster-data import (a cycle); both REQUIRED, so an omission
 * fails the typecheck.
 * @param {{type: string, replacedType?: string|null}} override
 * @param {string} baseShift  the member's base roster shift for that date
 * @param {boolean} sunday
 * @param {boolean} christmasDay  25 or 26 December (`isChristmasOrBoxingDay`)
 * @returns {boolean} true → ignore the override, keep the base shift
 */
export function isOverrideDisplaySuppressed(override, baseShift, sunday, christmasDay) {
    switch (override.type) {
        // A swapped-in day the absence replaced shows it; `replacedType` is its only record.
        case 'sick':         return sunday || christmasDay === true || (isRestShift(baseShift)
            && isContractedWorkOverride(override.replacedType ? { type: override.replacedType } : null) !== true);
        case 'annual_leave': return sunday;
        // Owner decision: "yes", exactly as a Spare there.
        case 'other':        return sunday || christmasDay === true;
        case 'spare_shift':  return christmasDay === true;
        default:             return false;
    }
}

/**
 * 25 or 26 December in ANY year, unlike Christmas leave (`isChristmasClosureDate`, from 2026), because Save's no-Spare
 * rule applies in any year.
 * @param {string} dateStr  "YYYY-MM-DD"
 * @returns {boolean}
 */
export function isChristmasOrBoxingDay(dateStr) {
    return /^\d{4}-12-2[56]$/.test(String(dateStr ?? ''));
}

/**
 * The name of 25 or 26 December in any year, else null: the ONE place the two days are named.
 * @param {string} dateStr "YYYY-MM-DD"
 * @returns {'Christmas Day'|'Boxing Day'|null}
 */
export function christmasDayName(dateStr) {
    const s = String(dateStr ?? '');
    return /^\d{4}-12-25$/.test(s) ? 'Christmas Day' : /^\d{4}-12-26$/.test(s) ? 'Boxing Day' : null;
}

/**
 * Group AL/absence dates into contiguous periods for the booked-dates boxes, merging two dates when every day BETWEEN
 * them is a rest gap (so Fri + Mon is one period).
 * @param {string[]} dateList  sorted ascending "YYYY-MM-DD", already Sunday-filtered
 * @param {(dateStr: string) => boolean} isRestGap  true if the date is a skippable rest gap
 * @param {(dateStr: string) => string} addDay      the next calendar day after `dateStr`
 * @returns {{ start: string, end: string, count: number }[]}
 */
export function mergeBookedPeriods(dateList, isRestGap, addDay) {
    if (!dateList.length) return [];
    const periods = [];
    let periodStart = dateList[0];
    let periodEnd   = dateList[0];
    let count       = 1;
    for (let i = 1; i < dateList.length; i++) {
        const prev = dateList[i - 1];
        const curr = dateList[i];
        let gapAllRest = true;
        let cursor = addDay(prev);
        while (cursor < curr) {
            if (!isRestGap(cursor)) { gapAllRest = false; break; }
            cursor = addDay(cursor);
        }
        if (gapAllRest) {
            periodEnd = curr;
            count++;
        } else {
            periods.push({ start: periodStart, end: periodEnd, count });
            periodStart = curr;
            periodEnd   = curr;
            count       = 1;
        }
    }
    periods.push({ start: periodStart, end: periodEnd, count });
    return periods;
}

/** A Firestore Timestamp, {seconds} or Date → milliseconds; 0 for anything else. @param {any} ts @returns {number} */
export function tsToMillis(ts) {
    if (!ts) return 0;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
    // Cache-inserted docs carry `createdAt: new Date()`; 0 here would rank a JUST-SAVED override below a stale
    // duplicate.
    if (ts instanceof Date) return ts.getTime();
    return 0;
}

/**
 * True if `date` is before the member's startDate (false without one). getBaseShift already returns 'RD' there, and an
 * override would undo that. Never inline the comparison.
 * @param {TeamMember} member
 * @param {Date} date
 * @returns {boolean}
 */
export function isBeforeMemberStart(member, date) {
    if (!member.startDate) return false;
    const s = member.startDate;
    return date < new Date(s.getFullYear(), s.getMonth(), s.getDate());
}

/**
 * Normalise a Firestore override document into the cache record shape: the single source, since divergent defaults are
 * precedence bugs. ONE writer only, calendar-overrides.js: a second reconciler racing it evicts Team View's records
 * (CALENDAR_DATA.md invariant 6).
 * @param {import('firebase/firestore').DocumentData} data - a Firestore override doc's `.data()`
 * @returns {{ value: any, note: string, type: string, source: any, createdAt: any, changedBy?: string }}
 */
export function toOverrideRecord(data) {
    return {
        value:     data.value,
        note:      data.note      || '',
        type:      data.type      || '',
        source:    data.source    || null,
        createdAt: data.createdAt || null,
        // The SAME shape as the admin cache, or a consumer silently misses a field.
        ...(data.replacedType ? { replacedType: data.replacedType } : {}),
        ...(data.changedBy ? { changedBy: data.changedBy } : {}),
        ...(Number.isInteger(data.leaveYear) ? { leaveYear: data.leaveYear } : {}),
    };
}

/**
 * Validated records from a range-query snapshot, for `reconcileRangeIntoCache`. Malformed docs are skipped and only the
 * doc **id** logged, never the body (names, free text).
 * @param {{ forEach: (cb: (doc: any) => void) => void }} snapshot - a Firestore QuerySnapshot
 * @returns {Array<{ memberName: string, date: string, record: ReturnType<typeof toOverrideRecord> }>}
 */
export function collectOverrideRecords(snapshot) {
    /** @type {Array<{ memberName: string, date: string, record: any }>} */
    const records = [];
    snapshot.forEach((/** @type {import('firebase/firestore').QueryDocumentSnapshot} */ doc) => {
        const data = doc.data();
        if (!data.memberName || !data.date || !data.value) {
            console.error('[Firestore] Skipping malformed override document:', doc.id);
            return;
        }
        records.push({ memberName: data.memberName, date: data.date, record: toOverrideRecord(data) });
    });
    return records;
}

/**
 * An override's Firestore WRITE document: the SINGLE source for the field set the rules require (a field hand-built on
 * one path is a silent `permission-denied` there). `createdAt` is INJECTED, keeping this Firebase-free.
 * `note` IS WRITE-ONLY AND ALWAYS '': free text about a colleague is a GDPR exposure, but the rules require it.
 * Retiring it is three backend-first pushes, in order: (1) rules drop `note == ''`, keeping it in `hasOnly`;
 * (2) the client stops writing it; (3) rules drop it from `hasOnly` (docs/DATA_MODEL.md → overrides).
 * `uploadId` comes ONLY from the third argument: the leave sheet's Undo trusts a record carrying it as that Save's own,
 * which holds only while every other save drops it.
 * @param {{memberName:string, date:string, type:string, value:any, note?:string, source:string, changedBy:string, replacedType?:string|null, leaveYear?:number|null}} f
 * @param {*} createdAt  a Firestore serverTimestamp() sentinel for the write
 * @param {{ uploadId?: string|null }} [opts]  `uploadId`: the leave sheet Save's log id, from that Save alone
 * @returns {{memberName:string, date:string, type:string, value:any, note:string, source:string, createdAt:*, changedBy:string, uploadId?:string}}
 */
export function buildOverrideWrite(f, createdAt, { uploadId = null } = {}) {
    return {
        memberName: f.memberName,
        date:       f.date,
        type:       f.type,
        value:      f.value,
        note:       f.note ?? '',
        source:     f.source,
        // Only when there IS one: the rules' `is string` refuses a null.
        ...(f.replacedType ? { replacedType: f.replacedType } : {}),
        // Only one the rules accept; anything else would refuse the write.
        ...(isValidLeaveYear(f.date, f.leaveYear) && f.type === 'annual_leave' ? { leaveYear: f.leaveYear } : {}),
        createdAt,
        changedBy:  f.changedBy,
        ...(uploadId ? { uploadId } : {}),
    };
}

/**
 * The OPTIMISTIC cache record for a just-written override: the write's fields minus `changedBy`, plus the doc `id` and
 * a real `Date` `createdAt`.
 * @param {string} id  the new Firestore doc id
 * @param {{memberName:string, date:string, type:string, value:any, note?:string, source:string, replacedType?:string|null, leaveYear?:number|null}} f
 * @param {Date} createdAt  `new Date()`
 * @returns {{id:string, memberName:string, date:string, type:string, value:any, note:string, source:string, createdAt:Date}}
 */
export function buildOverrideCacheRecord(id, f, createdAt) {
    return {
        id,
        memberName: f.memberName,
        date:       f.date,
        type:       f.type,
        value:      f.value,
        note:       f.note ?? '',
        source:     f.source,
        // The same tests as the write, so the mirror never holds a choice the server refused.
        ...(f.replacedType ? { replacedType: f.replacedType } : {}),
        ...(isValidLeaveYear(f.date, f.leaveYear) && f.type === 'annual_leave' ? { leaveYear: f.leaveYear } : {}),
        createdAt,
    };
}

/**
 * The `replacedType` a new override should carry, given the one it deletes.
 * STORED, NOT DERIVED: recording leave DESTROYS the override that said what the day was; for a swapped-in day it was
 * the only record of the contract, and without it the leave goes free.
 * THE INHERIT RULE: same type in, same type out ⇒ carry the original forward, or re-saving a booking erases it.
 * @param {{type?:string, replacedType?:string|null}|null|undefined} existing the doc being deleted
 * @param {string} newType the type being written
 * @returns {string|null}
 */
export function nextReplacedType(existing, newType) {
    if (!existing || !existing.type) return null;
    if (existing.type === newType) return existing.replacedType || null;
    // CHAIN THROUGH AN ABSENCE (swap → sick → AL): it carries no contract information, so what IT replaced is kept.
    // An informative type (`shift`, `rdw`, `correction`…) IS the fact and wins.
    if (existing.replacedType && isContractedWorkOverride({ type: existing.type }) === null) {
        return existing.replacedType;
    }
    return existing.type;
}

/**
 * An override of any shape the app holds, as `shouldReplaceOverride` ranks it.
 * @typedef {{ source?: string|null, createdAt?: unknown, memberName?: string, date?: string, type?: string,
 *   value?: string }} OverrideRanking
 */

/**
 * The `source` of a record a weekly roster upload wrote; every other record was made by hand, one with no source
 * included. THE ONE SPELLING: a mistyped copy reads an upload's record as hand-made, and the source decides what a Save
 * may delete. (firestore.rules holds the word a second time, as it must.)
 */
export const ROSTER_IMPORT = 'roster_import';

/** Did a weekly roster upload write this record? @param {{ source?: unknown }|null|undefined} record @returns {boolean} */
export const isRosterImport = (record) => record?.source === ROSTER_IMPORT;

/**
 * Should `incoming` replace `existing` in the cache? (1) A manual override always beats roster_import, so a human
 * correction survives a re-upload; (2) within a source class, the newer createdAt wins.
 * @param {OverrideRanking|null|undefined} existing
 * @param {OverrideRanking} incoming
 * @returns {boolean}
 */
export function shouldReplaceOverride(existing, incoming) {
    if (!existing) return true;
    const existingIsImport = isRosterImport(existing), incomingIsImport = isRosterImport(incoming);
    if (existingIsImport && !incomingIsImport) return true;
    if (!existingIsImport && incomingIsImport) return false;
    return tsToMillis(incoming.createdAt) >= tsToMillis(existing.createdAt);
}

/**
 * The record that wins each date across ALL of one member's records (an orphaned leave copy beside a newer shift must
 * not win). Use this rather than a loop of its own.
 * @param {any[]|null|undefined} records @param {string} name
 * @returns {Map<string, any>}
 */
export function winnersByDate(records, name) {
    /** @type {Map<string, any>} */ const out = new Map();
    for (const r of records || []) {
        if (!r || r.memberName !== name || typeof r.date !== 'string') continue;
        if (shouldReplaceOverride(out.get(r.date), r)) out.set(r.date, r);
    }
    return out;
}

/**
 * Ids being DELETED, widened by the MANUAL copies of the same day each OUTRANKS (older duplicates, which would surface
 * once the record above went). Only those, never the one on screen; an exact tie goes to the larger id. An import is
 * deleted alone.
 * @param {any[]} rows every record the caller holds
 * @param {Iterable<string>} ids the records being deleted
 * @returns {Set<string>} `ids` and every copy they outrank
 */
export function withOutrankedManualCopies(rows, ids) {
    const outranks = (/** @type {OverrideRanking & { id?: unknown }} */ r, /** @type {OverrideRanking & { id?: unknown }} */ o) =>
        shouldReplaceOverride(o, r) && (!shouldReplaceOverride(r, o) || String(r.id) > String(o.id));
    const out = new Set(ids);
    for (const id of [...out]) {
        const r = rows.find(o => o.id === id);
        if (!r || isRosterImport(r)) continue;
        rows.filter(o => o.id !== r.id && o.memberName === r.memberName && o.date === r.date && !isRosterImport(o) && outranks(r, o))
            .forEach(o => out.add(o.id));
    }
    return out;
}

/**
 * The records IN FORCE on a list: a roster PDF's entry standing under somebody's hand-made change of the same day
 * decides nothing until that change is deleted (`shouldReplaceOverride`), so it is left out.
 * @template {{ source?: unknown, memberName?: string, date?: string }} T
 * @param {T[]} rows every record held for the days listed @returns {T[]}
 */
export function withoutOutrankedImports(rows) {
    const day = (/** @type {T} */ r) => `${r.memberName}|${r.date}`;
    const byHand = new Set(rows.filter(r => !isRosterImport(r)).map(day));
    return rows.filter(r => !isRosterImport(r) || !byHand.has(day(r)));
}

/**
 * Reconcile a date-range snapshot into the shared cache AUTHORITATIVELY: each in-range key's winner is rebuilt from the
 * SNAPSHOT ALONE, never merged with the stale cache (a merge keeps a deleted manual override alive over an import), and
 * an omitted key is a genuine delete. Mutates in place.
 * **`authoritative: false`** merges but evicts NOTHING: a local-cache read (`getDocsFromCache`) is a possibly-stale
 * SUBSET. Only a server range query may evict.
 * @param {Map<string, any>} cache     the shared rosterOverridesCache
 * @param {Array<{ memberName: string, date: string, record: any }>} records  validated snapshot rows
 * @param {string} startStr  'YYYY-MM-DD' inclusive range start
 * @param {string} endStr    'YYYY-MM-DD' inclusive range end
 * @param {{ authoritative?: boolean }} [opts]
 * @returns {boolean} true if any in-range cache slot's display changed, so a caller can gate a repaint
 */
export function reconcileRangeIntoCache(cache, records, startStr, endStr, opts = {}) {
    const authoritative = opts.authoritative !== false;   // default true — the server-read behaviour
    // 1. Fresh winners for this range, from the snapshot alone.
    const winners = new Map();
    for (const { memberName, date, record } of records) {
        const key = `${memberName}|${date}`;
        if (shouldReplaceOverride(winners.get(key), record)) winners.set(key, record);
    }
    let displayChanged = false;
    // 2. Evict in-range keys the snapshot no longer covers (deleted in Firestore). Authoritative only (above).
    for (const key of authoritative ? [...cache.keys()] : []) {
        const dateStr = key.slice(key.indexOf('|') + 1);
        if (dateStr >= startStr && dateStr <= endStr && !winners.has(key)) {
            cache.delete(key);
            displayChanged = true;
        }
    }
    // 3. Store each fresh winner, always, so its metadata is current.
    for (const [key, record] of winners) {
        const existing = cache.get(key);
        // ADD A FIELD HERE whenever a display path starts reading it, or the screen goes stale.
        const shown = ['type', 'value', 'note', 'source', 'changedBy', 'leaveYear', 'replacedType'];
        if (!existing || shown.some(f => existing[f] !== record[f])) displayChanged = true;
        cache.set(key, record);
    }
    return displayChanged;
}

/** A "YYYY-MM-DD" moved by ±N days (UTC-safe). @param {string} dateStr @param {number} deltaDays @returns {string} */
export function shiftISODate(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/**
 * The override ids to delete when removing one AL/absence range. A range over a Sunday writes `correction`/`RD` there
 * (never leave), and overlapping ranges share ONE correction doc; it is kept while a remaining leave override is within
 * TWO days either side (the adjacent Saturday is often a rest day, so ±1 would resurrect the worked Sunday in the
 * middle of remaining leave).
 * THE EDGE SUNDAY: the Recorded-dates list never shows a Sunday, so a booking ending or starting on one is listed short
 * of it. The Sunday straight after `end` / before `start`, reached through rest days, counts as part of the range
 * …BUT ONLY A CORRECTION THAT BOOKING WROTE, never a roster PDF's: `recordRangeOverrides` commits leave and corrections in one batch, so
 * their `createdAt`s are one instant; an edge correction with another stamp (a manager's own Rest Day) is kept.
 * INTERIOR Sundays go with the period, but never a rest day a roster PDF printed there, unless that upload printed the leave too:
 * without it the day shows the base pattern's turn.
 * EACH DAY IS ASKED FOR WHAT IT SHOWS (`winnersByDate`), now for what goes and AFTERWARDS for what is left: a roster PDF's
 * entry under a hand change is no leave until that change is deleted, and then it is.
 * @param {Array<{id:string,memberName:string,date:string,type:string,value:string,createdAt?:any,source?:unknown}>} allOverrides
 * @param {{type:string, memberName:string, start:string, end:string,
 *          isRestGap?: (dateStr: string) => boolean}} range  type is 'annual_leave' | 'sick'; start/end
 *        inclusive YYYY-MM-DD; `isRestGap` true for a base rest day the booking could have skipped
 * @returns {string[]} override document IDs to delete
 */
export function computePeriodDeleteIds(allOverrides, { type, memberName, start, end, isRestGap = () => false }) {
    const inRange = (/** @type {{ memberName: string, date: string }} */ o) => o.memberName === memberName && o.date >= start && o.date <= end;
    const shown = winnersByDate(allOverrides, memberName);
    const leaveIds = new Set(allOverrides.filter(o => inRange(o) && o.type === type && shown.get(o.date)?.type === type).map(o => o.id));
    // Dates of AL/sick overrides (either type) that SURVIVE this delete.
    const going = withOutrankedManualCopies(allOverrides, leaveIds);
    const remainingLeaveDates = new Set(
        [...winnersByDate(allOverrides.filter(o => !going.has(o.id)), memberName).values()]
            .filter(o => o.type === 'annual_leave' || o.type === 'sick').map(o => o.date)
    );
    // ACCEPTED TRADE-OFF: docs carry no booking identity, so this can FALSE-KEEP a stale RD. The opposite error
    // resurrects a WORKED shift inside someone's leave.
    const _spansSunday = (/** @type {string} */ sundayISO) =>
        [-2, -1, 1, 2].some(off => remainingLeaveDates.has(shiftISODate(sundayISO, off)));
    /** The first Sunday stepping `dir` from `from`, if only rest days lie between. @param {string} from @param {number} dir */
    const edgeSunday = (from, dir) => {
        let d = shiftISODate(from, dir);
        for (let i = 0; i < 6 && !isSunday(d); i++, d = shiftISODate(d, dir)) if (!isRestGap(d)) return null;
        return isSunday(d) ? d : null;
    };
    const edges = new Set([edgeSunday(end, 1), edgeSunday(start, -1)].filter(Boolean));
    const bookedAt = new Set(allOverrides.filter(o => leaveIds.has(o.id)).map(o => tsToMillis(o.createdAt)).filter(Boolean));
    const sameBooking = (/** @type {{ date: string, source?: unknown, createdAt?: unknown }} */ o) => !isRosterImport(o) && edges.has(o.date) && bookedAt.has(tsToMillis(o.createdAt));
    const correctionIds = allOverrides
        .filter(o => o.memberName === memberName && ((inRange(o) && (!isRosterImport(o) || bookedAt.has(tsToMillis(o.createdAt)))) || sameBooking(o)) &&
            o.type === 'correction' && o.value === 'RD' && isSunday(o.date) &&
            shown.get(o.date)?.type === 'correction' && !_spansSunday(o.date))
        .map(o => o.id);
    return [...leaveIds, ...correctionIds];
}

/** A worked time range, `HH:MM-HH:MM`, a one-digit hour accepted (deliberately looser than roster-data's
 *  `SHIFT_TIME_REGEX`). The ONE spelling of the test: the roster import, Change a Shift and the leave sheet's words ask
 *  these, never a regex of their own. The bounded range a RECORD may hold is `CLOCK_RANGE` (other-day.js). */
const TIME_RANGE = String.raw`\d{1,2}:\d{2}-\d{1,2}:\d{2}`;
const TIME_RANGE_RE = new RegExp(`^${TIME_RANGE}$`);
const TIME_RANGE_ANYWHERE = new RegExp(TIME_RANGE);
/** Is this value exactly a worked time range? @param {unknown} v @returns {boolean} */
export const isTimeRange = v => typeof v === 'string' && TIME_RANGE_RE.test(v);
/** The first worked time range written anywhere in a reading ("RDW 14:30-22:00 or Absent"), or null.
 *  @param {unknown} v @returns {string|null} */
export const findTimeRange = v => String(v).match(TIME_RANGE_ANYWHERE)?.[0] ?? null;

/**
 * Resolve an override onto a base shift into ONE canonical display descriptor: the single ladder for the calendar
 * renderer, Team Week View and month legend.
 * @param {any}     override  null for a before-start or absent override
 * @param {string}  baseShift from getBaseShift (Christmas/startDate already applied)
 * @param {boolean} sunday
 * @param {boolean} christmasDay  isChristmasOrBoxingDay(dateStr)
 * @returns {{ shift: string, rdwTime: string, derivedRdw: boolean }}
 *   shift      `baseShift` when there is no override or it is suppressed; `'RDW'` for an rdw override; otherwise
 *              `override.value` (AL→'AL', SICK→'SICK', correction→'RD', spare_shift→'SPARE', the raw Other value).
 *   rdwTime    rdw override → `override.value`; parseable Other → its hours-slot string (actual time → 'RDW' → the
 *              base shift's own time → ''); '' otherwise.
 *   derivedRdw true when the day is rest-day working by DERIVATION, not an `rdw` override: a parseable Other day with
 *              the flag or a rest-day base, or a timed `shift` on a Sunday.
 */
export function resolveEffectiveShift(override, baseShift, sunday, christmasDay) {
    if (!override || isOverrideDisplaySuppressed(override, baseShift, sunday, christmasDay)) {
        return { shift: baseShift, rdwTime: '', derivedRdw: false };
    }
    if (override.type === 'rdw') {
        return { shift: 'RDW', rdwTime: override.value, derivedRdw: false };
    }
    // A worked Sunday is ALWAYS Rest Day Working, so a legacy Sunday `shift` must DISPLAY as 💼 RDW, matching the pay
    // engine (any worked Sunday pays 1.5×).
    if (sunday && override.type === 'shift' && isTimeRange(override.value)) {
        return { shift: 'RDW', rdwTime: override.value, derivedRdw: true };
    }
    const parsedOther = override.type === 'other' ? parseOtherValue(override.value) : null;
    if (parsedOther) {
        const derivedRdw = parsedOther.rdw || isRestShift(baseShift);
        // `hideBaseTime` flavours (Meetings, Union) skip the base-time fallback: attend-an-event days.
        const showsBaseTime = !OTHER_FLAVOURS[parsedOther.flavour]?.hideBaseTime;
        const rdwTime = parsedOther.time ?? (derivedRdw ? 'RDW'
            : (showsBaseTime && isTimeRange(baseShift) ? baseShift : ''));
        return { shift: override.value, rdwTime, derivedRdw };
    }
    return { shift: override.value, rdwTime: '', derivedRdw: false };
}

/**
 * THE TIME A DAY'S HOURS SLOT HOLDS, for the Calendar cell (`dayCellParts`) and "Who's on with me" (`workedTimes`,
 * team-overlap.js) alike. RDW and Other days carry it in `rdwTime`; their `shift` is a sentinel. Unfiltered: may be
 * 'RDW', '' or a non-time.
 * @param {string} shift  the resolved `shift`
 * @param {string} [rdwTime]  the resolved `rdwTime`
 * @returns {string}
 */
export function hoursSlotTime(shift, rdwTime = '') {
    return (shift === 'RDW' || isOtherValue(shift)) ? (rdwTime || '') : shift;
}

// ── WHAT MAY NOT BE RECORDED ON A SUNDAY ── Sundays are not contracted for any grade, so leave, an absence and an
// "Other" day cannot apply, and a worked Sunday is always RDW. Enforced at SEVERAL points on purpose, but the POLICY is
// declared once, here. The bulk apply, the leave sheet (al-leave-plan.js) and the roster import (roster-cell-rules.js,
// roster-entry-control.js) CONSULT it. Two keep a bespoke copy, pinned to this list by override-utils.test.mjs:
//   · the week-grid PILLS (`admin-day-pills.js`) — per-pill wording.
//   · the single-row SAVE (`collectWeekRows`): `shift` PROMOTED to `rdw`, Other refused unless Spare, leave and absence
//   refused.
// NOT wired here: `isOverrideDisplaySuppressed` asks what may be SHOWN. A legacy Sunday `shift` still shows; hiding a
// worked day is worse.
// TWO VOCABULARIES, DELIBERATELY NOT COLLAPSED: admin reasons in override TYPE ids, the import in parsed VALUES;
// translating at the point of use is where a translation gets skipped.

/** Override TYPES that may never be written to a Sunday. `rdw` is deliberately absent: Sunday work is overtime.
 *  @type {readonly string[]} */
export const SUNDAY_FORBIDDEN_TYPES = Object.freeze(['annual_leave', 'sick', 'other', 'shift']);

/** @param {string} type an override type id @returns {boolean} */
export function isForbiddenOnSunday(type) { return SUNDAY_FORBIDDEN_TYPES.includes(type); }

/** "This time is rest-day working", between a roster's parse and its save only: an override's `type` carries it instead. */
export const RDW_PREFIX = 'RDW|';

/**
 * The parsed-roster VALUE a chosen override TYPE (plus times) amounts to, so a cell the review answers by hand goes
 * through `normaliseCellValue` and every guard. `other` is deliberately NOT handled: the entry control uses
 * `composeOtherValue`, the one implementation of its grammar.
 * @param {string} type an override type id (`PILL_TYPES` vocabulary)
 * @param {string} [from] `HH:MM`
 * @param {string} [to] `HH:MM`
 * @returns {string|null} null when the entry is incomplete or unsupported
 */
export function manualCellValue(type, from = '', to = '') {
    if (type === 'correction')   return 'RD';
    if (type === 'annual_leave') return 'AL';
    if (type === 'sick')         return 'SICK';
    if (type === 'spare_shift')  return 'SPARE';
    if (type !== 'shift' && type !== 'rdw') return null;   // incl. `other` — see above
    // The boxes are text, so nothing else rejects `29:00`. `24:00` is refused too: a midnight finish is `00:00`.
    if (!isClockTime(from) || !isClockTime(to)) return null;
    const range = `${from}-${to}`;
    return type === 'rdw' ? `${RDW_PREFIX}${range}` : range;
}

/** Parsed roster VALUES that cannot stand on a Sunday, and what they become instead. The import NORMALISES rather than
 *  refusing: rejecting the week over one cell would lose the other six. An Other day printed WITH times keeps them:
 *  Sunday work, not rest (roster-import.md). @param {string} value @returns {string} */
export function sundaySafeValue(value) {
    return value === 'AL' || value === 'SICK' ? 'RD' : isOtherValue(value) ? (parseOtherValue(value)?.time || 'RD') : value;
}

/**
 * Split ordered override writes into batches under Firestore's 500-write cap, counted in WRITES and closed at `max`. An
 * item `keepWithPrevious` names never STARTS a batch: a Sunday correction must share its leave's server stamp
 * (`computePeriodDeleteIds`), unless keeping it would pass the HARD 500, where a batch Firestore refuses whole is worse
 * than a split stamp. Order kept, every item once. Pure.
 * @template T
 * @param {T[]} items
 * @param {(item: T) => number} writesFor
 * @param {{ max?: number, keepWithPrevious?: (item: T) => boolean }} [opts]
 * @returns {T[][]}
 */
export function chunkByWrites(items, writesFor, { max = 450, keepWithPrevious = () => false } = {}) {
    const HARD_CAP = 500;
    /** @type {T[][]} */ const chunks = [];
    /** @type {T[]} */ let cur = [];
    let writes = 0;
    for (const item of items) {
        const n = writesFor(item);
        const full = writes + n > max && !(keepWithPrevious(item) && writes + n <= HARD_CAP);
        if (cur.length && full) { chunks.push(cur); cur = []; writes = 0; }
        cur.push(item); writes += n;
    }
    if (cur.length) chunks.push(cur);
    return chunks;
}

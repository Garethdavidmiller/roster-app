// @ts-check
/**
 * override-compare.js — is the server's copy of a day still the record this page showed?
 *
 * Two editors work the same days: a manager and the admin can both have Admin open on one member's week. Every guarded
 * Admin write (a delete, a leave-year move, every ordinary save of a day: `commitChecked`) reads the day inside its
 * transaction (`commitIfUnchanged`, admin-override-store.js) and asks this before it deletes or rewrites it. Pure: no
 * DOM, no Firebase.
 *
 * Its own module because it is the RULE those writes share, and the line beside Save with them (`dayChangedSince`). Tests: override-utils.test.mjs → `sameOverrideRecord`; admin-week-plan.test.mjs → `dayChangedSince`.
 */

import { tsToMillis } from './override-utils.js';

/** A record's revision in milliseconds: a Firestore Timestamp, or the browser-test stub's number.
 *  @param {any} t @returns {number} */
const stampOf = (t) => (typeof t === 'number' ? t : tsToMillis(t));

/**
 * Is `now` — a record as the SERVER holds it — still the record `was`, as this page showed it? Everything that says
 * what the day is, what it cost, or who wrote it counts; `value`/`type` alone would let a January leave day moved to
 * the other year's allowance be rewritten over:
 *
 * - `memberName`, `date`, `type`, `value`, `note`, `source`, `replacedType` and `leaveYear`, an absent field equal to
 *   an empty one;
 * - `createdAt`, the revision: every write stamps it afresh, so a colleague who re-saved the same values still made a
 *   different record. EXCEPT on this page's own optimistic copy (`buildOverrideCacheRecord`), whose stamp is the
 *   device's clock and can never equal the server's: that copy is matched on its fields alone;
 * - `changedBy`, where the page has one (its own copies do not).
 *
 * Fails toward "changed": a needless refusal costs a reload, a missed change destroys a colleague's edit.
 * @param {any} was the record as this page showed it
 * @param {any} now the record as the server holds it
 * @returns {boolean}
 */
export function sameOverrideRecord(was, now) {
    if (!was || !now) return false;
    const opt = (/** @type {unknown} */ v) => v ?? null;
    for (const k of ['memberName', 'date', 'type', 'value']) if (was[k] !== now[k]) return false;
    if ((was.note ?? '') !== (now.note ?? '')) return false;
    for (const k of ['source', 'replacedType', 'leaveYear']) if (opt(was[k]) !== opt(now[k])) return false;
    if (!(was.createdAt instanceof Date) && stampOf(was.createdAt) !== stampOf(now.createdAt)) return false;
    if ('changedBy' in was && was.changedBy !== now.changedBy) return false;
    return true;
}

/**
 * Would a save of this day be refused, on the records the page holds NOW? The commit's own rule (`commitChecked`, admin-override-store.js) asked of what a
 * later read has brought in, so that the line beside Save never promises what Save will refuse, nor says no to what it will take (2 Jan 2027, both seen).
 *
 * - A day WRITTEN: the record its row showed is still there and the same, and the id a hand change is saved under holds nothing the row did not show. A
 *   roster upload has an id of its own, so one read since is saved over, as it is unread (KNOWN_LIMITATIONS.md).
 * - A day only REMOVED: the same, or gone. Deleted by somebody else, what was asked for has happened.
 * @param {{ id: string }|null|undefined} was  the record its row was drawn from, if any
 * @param {Map<string, any>} held  the page's records, by id
 * @param {string|null} writesTo  the id the save writes (`manualOverrideId`), or null for a day it only removes
 * @returns {boolean}
 */
export function dayChangedSince(was, held, writesTo) {
    const now = was ? held.get(was.id) : null;
    if (was && (now ? !sameOverrideRecord(was, now) : writesTo !== null)) return true;
    return writesTo !== null && writesTo !== was?.id && held.has(writesTo);
}

/**
 * A saved record as an unsaved-work draft keeps it (unsaved-draft.js rule 5): every field `sameOverrideRecord` reads,
 * plus the id, in a shape that survives JSON: `createdAt` as milliseconds, and this page's own optimistic copy marked
 * `own` instead. Null for a day with no record.
 *
 * Kept whole, because the save after a Restore cannot catch a change: it compares with what the restored row now SHOWS.
 * A draft keeping less would put an old edit back over a changed day with no "changed since".
 * @param {any} rec
 * @returns {Record<string, any>|null}
 */
export function keptRecord(rec) {
    if (!rec) return null;
    const own = rec.createdAt instanceof Date;
    /** @type {Record<string, any>} */
    const kept = { id: rec.id, memberName: rec.memberName, date: rec.date, type: rec.type, value: rec.value,
        note: rec.note ?? '', source: rec.source ?? null, replacedType: rec.replacedType ?? null,
        leaveYear: rec.leaveYear ?? null, createdAt: own ? null : stampOf(rec.createdAt), own };
    if ('changedBy' in rec) kept.changedBy = rec.changedBy ?? null;
    return kept;
}

/**
 * Is the record a day holds NOW still the one a draft kept (`keptRecord`)? A record that came or went is a change;
 * otherwise the same id and `sameOverrideRecord`'s rule.
 * @param {Record<string, any>|null|undefined} kept  as read back from storage
 * @param {any} now
 * @returns {boolean}
 */
export function sameKeptRecord(kept, now) {
    if (!kept || !now) return !kept && !now;
    if ((kept.id ?? null) !== (now.id ?? null)) return false;
    const { own, ...was } = kept;
    // An own copy compares on its fields alone: `sameOverrideRecord` skips the stamp of a `Date`.
    return sameOverrideRecord(own ? { ...was, createdAt: new Date(0) } : was, now);
}

/**
 * One override as this page HOLDS it, from a document read outside a transaction: Admin's lists (`loadOverrides`) and
 * the roster import's week (`fetchOverridesForWeek`).
 *
 * A document this device has written but not yet sent (`metadata.hasPendingWrites`) reads its pending
 * `serverTimestamp()` as null. Kept like that, it could never match the server's copy once the save landed, so the
 * page's OWN record would be refused as "someone else has changed this". It IS this page's own copy, so it is stamped
 * like one: a `Date` (the SDK's estimate), which `sameOverrideRecord` matches on its fields alone and `tsToMillis`
 * ranks as the newest.
 * @param {{ id: string, data: (options?: any) => any, metadata?: { hasPendingWrites?: boolean } }} d
 * @returns {any}
 */
export function overrideFromSnapshot(d) {
    const data = d.data();
    if (!d.metadata?.hasPendingWrites || data?.createdAt != null) return { id: d.id, ...data };
    const estimate = d.data({ serverTimestamps: 'estimate' })?.createdAt;
    return { id: d.id, ...data, createdAt: typeof estimate?.toDate === 'function' ? estimate.toDate() : new Date() };
}

// @ts-check
/**
 * link-designer-deletion.js — the PURE rules behind "Recently deleted" in the Link Designer.
 *
 * A soft delete: a `deletedAt` timestamp (+ `deletedBy`) on the document hides a design from the picker and keeps it
 * until a designer deliberately removes it for good — not an outright delete any designer could make behind one
 * confirm. No DOM, no Firebase.
 *
 * ── THE BIN IS PERMANENT, BY DECISION (owner, 19 Sep 2026) ──────────────────────────────────────
 *
 * No client-side age check survives a device clock running 30 days fast, which makes every recent deletion look expired
 * and destroys a colleague's work. A soft-deleted design is already invisible and restorable and costs almost nothing
 * to keep; the one thing a purge adds is destroying work unattended — the failure this feature prevents. So the expiry
 * machinery is GONE, not dormant (*a knob that drives nothing is the `SOFT_DELETE_RETENTION_DAYS` mistake*: a dormant
 * constant once kept a countdown on screen for versions after nothing honoured it). If a sweep is ever wanted, git has
 * it — and it would be a Cloud Function on SERVER time.
 *
 * What remains: hide it, say who binned it and when, sort it, and one deliberate **Remove for good** with a
 * transactional read-and-delete.
 *
 * **The last saved design CAN be binned.** The picker always carries the shortlisted proposals, and deleting the last
 * design opens the first of them, as Keep only the shortlist does.
 */

import { timeMs } from './link-designer-design-doc.js';

const DAY_MS = 86_400_000;

/**
 * Is this design in the bin? Tests for the PRESENCE of the key, not a usable timestamp: right after a delete the
 * writer's snapshot carries `deletedAt: null`, and requiring a number would leave the design in that device's picker
 * until a round trip it may not get offline. Restore clears the field entirely (`deleteField()`), so an absent key is
 * unambiguous.
 * @param {{ deletedAt?: unknown }|null|undefined} data - the Firestore document data
 * @returns {boolean}
 */
export function isDeleted(data) {
    return !!data
        && Object.prototype.hasOwnProperty.call(data, 'deletedAt')
        && data.deletedAt !== undefined;
}

/** Local midnight at the start of the day `ms` falls on. @param {number} ms */
const startOfLocalDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/**
 * The staff-facing line under a deleted design's name — who and when, calm and factual.
 *
 * ⚠️ **IT NEVER PROMISES A REMOVAL DATE.** The bin is permanent (see the header): a countdown described something that
 * does not happen, contradicting in the same dialog the panel's own "Nothing is deleted automatically", and a designer
 * believing it might hurry or write work off. This line reports AGE and nothing else.
 * @param {any} data - the Firestore document data ({deletedAt, deletedBy})
 * @param {number} nowMs
 * @returns {string}
 */
export function deletedLabel(data, nowMs) {
    const by   = (data?.deletedBy || '').trim();
    const at   = timeMs(data?.deletedAt);
    const who  = by ? ` by ${by}` : '';
    if (at === null) return `Deleted${who}`;
    // CALENDAR days, not 24-hour periods (as `lastSavedLabel`): a design binned at 23:30 is not "Deleted today" at
    // 00:30. Rounded, because a day across a clock change is 23 or 25 hours; floored at 0, because a server timestamp
    // can run a little ahead of this device.
    const ageDays = Math.max(0, Math.round((startOfLocalDay(nowMs) - startOfLocalDay(at)) / DAY_MS));
    const when = ageDays === 0 ? 'today' : ageDays === 1 ? 'yesterday' : `${ageDays} days ago`;
    return `Deleted ${when}${who}`;
}

/**
 * Order the bin: most recently deleted first. An UNRESOLVED `deletedAt` sorts to the TOP — it is the deletion that just
 * happened here. The two-null case is returned explicitly: `Infinity - Infinity` is `NaN`, and a NaN comparator gives
 * an implementation-defined order silently. Returns a NEW array.
 * @template {{deletedAt?: any}} T
 * @param {T[]} entries
 * @returns {T[]}
 */
export function sortByDeleted(entries) {
    return (entries || []).slice().sort((a, b) => {
        const ka = timeMs(a?.deletedAt);
        const kb = timeMs(b?.deletedAt);
        if (ka === null && kb === null) return 0;
        if (ka === null) return -1;
        if (kb === null) return 1;
        return kb - ka;
    });
}

/**
 * What a delete FOUND, in a sentence. The store answers `'deleted'`, `'already-deleted'` (with the binned copy) or
 * `'gone'`: the reader's own delete; a colleague's, attributed to THEM like the bin row, never the reader; a design
 * removed for good, with no bin row.
 *
 * A QUEUED delete (`queued`, the store's own flag: offline, only this browser has it) is not reported as done
 * (16 Dec 2026): colleagues still see the design until it uploads, as a queued save says ("A queued save does not say
 * ✓ Saved", link-designer.md). Only the reader's own delete is ever queued.
 * @param {'deleted'|'already-deleted'|'gone'} found @param {string} name @param {any} [deletedData]
 * @param {{ queued?: boolean }} [o]
 * @returns {string}
 */
export function deleteOutcomeLine(found, name, deletedData, { queued = false } = {}) {
    if (found === 'gone') return `“${name}” had already been removed for good.`;
    if (found === 'already-deleted') {
        return `“${name}” is in Recently deleted — ${String(deletedData?.deletedBy ?? '').trim() || 'someone'} had already deleted it.`;
    }
    if (queued) {
        return `“${name}” is in Recently deleted in this browser only — colleagues still see it until it uploads, the next `
            + 'time the Link Designer is open here with a connection.';
    }
    return `“${name}” is in Recently deleted.`;
}

/**
 * Why a rename did not happen when its design was no longer live: binned by a colleague (named, in Recently deleted) or
 * removed for good. Never "check your connection", which no retry could answer.
 * @param {string} name @param {any} deletedData  the binned copy, or null when it was removed for good
 * @returns {string}
 */
export function renameRefusedLine(name, deletedData) {
    return deletedData
        ? `“${name}” was not renamed — ${String(deletedData.deletedBy ?? '').trim() || 'someone'} deleted it while it was open here. It is in Recently deleted.`
        : `“${name}” was not renamed — it was removed for good while it was open here.`;
}

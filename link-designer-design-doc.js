// @ts-check
/**
 * link-designer-design-doc.js — the SHAPE of a link design, in memory and in Firestore, and every conversion
 * between the two. One home, because hand-assembled design objects fail silently: a field left out is a
 * design that quietly loses something (the bin once dropped `window`, and the next save wrote the app default
 * over the design's moved boundary; the retired `combined-28` migration had the same gap).
 *
 * THE THREE RULES:
 * 1. **Every shape carries `window`** — what the heat map measures gaps against.
 * 2. **Everything arriving FROM Firestore is normalised; nothing already in memory is re-normalised** — so
 *    exactly one time format exists in memory (a legacy "6:00-14:00" once counted in day totals while
 *    invisible to the heat map and turnaround checks).
 * 3. **The live working copy DEEP COPIES its patterns**: the grid mutates it cell by cell, and shared rows
 *    would move the concurrency baseline underneath it.
 */

import { formatDayMonth, formatDayMonthYear, formatClock } from './date-format.js';
import { normalisePatterns, ROTATING_LINES, isRest } from './link-designer-design.js';
import { normaliseWindow } from './link-designer-window.js';

/**
 * WHEN, in ms, from any of the shapes a time arrives in here — a Firestore Timestamp, a Date (`savedAt`, this device's
 * record of a save) or epoch ms — or null when there is none to read. A `serverTimestamp()` write reads back **null on
 * the writing device** until the server resolves it: a normal state, not corruption. THE ONE READER of a design's
 * times (16 Dec 2026): the bin's age, the picker's order, the shortlist's "older" and the old-length move each had
 * their own, and a time one of them could read and another could not sorted and labelled the same design differently.
 * @param {number|Date|{ toMillis?: () => number, toDate?: () => Date }|null|undefined} v  anything else reads as null
 * @returns {number|null}
 */
export function timeMs(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
    // A Firestore Timestamp has both; a test double or a stub often only one.
    const ms = typeof v?.toMillis === 'function' ? v.toMillis()
        : typeof v?.toDate === 'function' ? v.toDate()?.getTime?.() : null;
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
}

/**
 * The words for WHEN a save happened, in the app's one reading: TODAY is a time; older gains the day and month; another
 * year gains the year too (a December 2026 proposal may be read next spring). The save row (`lastSavedLabel`) and the
 * masthead pill (`statusCopy`, link-designer-design-header.js) both build on it, so the two cannot drift apart.
 * @param {Date} when @param {Date} now
 * @returns {{ today: boolean, time: string, date: string }}  `date` is given for today too: a picker row, with no room
 *   for a time, shows a date whatever the day
 */
export function saveWhenWords(when, now) {
    const today = when.getFullYear() === now.getFullYear()
        && when.getMonth() === now.getMonth()
        && when.getDate() === now.getDate();
    const date = when.getFullYear() === now.getFullYear() ? formatDayMonth(when) : formatDayMonthYear(when);
    return { today, time: formatClock(when), date };
}

/** A design row read from Firestore, normalised for use in memory.
 * @typedef {{id: string, name: string, patterns: Record<string, any>, window: any,
 *            updatedAt: any, updatedBy: string, revision: number|null}} DesignEntry */

/** A design in the Recently-deleted bin.
 * @typedef {{id: string, name: string, patterns: Record<string, any>, window: any,
 *            deletedAt: any, deletedBy: string}} BinEntry */

/**
 * THE 26-LINE RELEASE (v24.47). Designs last saved before this were drawn for the 24-line link;
 * the owner's decision (3 Oct 2026) is that they go to Recently deleted, where they can still be
 * restored. The START of the release day, UTC, and deliberately not its end: a design begun on the
 * new page that day and painted only on lines 1–24 so far would otherwise be binned on its next
 * open. The cost runs the safe way — a 24-line design saved that day by a not-yet-updated page stays
 * in the list, where a designer can delete it.
 */
export const LINK_26_FROM = Date.UTC(2026, 9, 3);

/** How long the link was before the release — history, not a setting (exported for the copy that names it). */
export const PREVIOUS_LINK_LENGTH = 24;

/**
 * Was this live design drawn for the 24-line link? ALL THREE must hold:
 *   · last saved BEFORE the release — anything saved since, a bin RESTORE included (it stamps `updatedAt`),
 *   is never moved again: restoring is a decision;
 *   · nothing on the lines past 24 — a design drawn at the new length on release day is not mistaken by the
 *   clock;
 *   · something ON the first 24 — a BLANK design is left alone.
 * An unresolved timestamp (`null`, a pending save) is NOT old: leave the design where it is.
 * @param {{ patterns?: Record<string, any>, updatedAt?: any }} entry
 * @param {number} [lines=ROTATING_LINES]
 */
export function isPre26Design(entry, lines = ROTATING_LINES) {
    const ms = timeMs(entry?.updatedAt);
    if (ms === null || ms >= LINK_26_FROM) return false;
    const drawn = (/** @type {number} */ pos) => {
        const row = entry?.patterns?.[String(pos)];
        return !!row && Object.values(row).some(v => !isRest(v));
    };
    for (let pos = PREVIOUS_LINK_LENGTH + 1; pos <= lines; pos++) if (drawn(pos)) return false;
    // …and something WAS drawn on the old lines. A blank design (New blank design, or one nobody has
    // painted yet) says nothing about which link it was for — and binning one created on the release
    // day would take a designer's new design away on their next page open.
    for (let pos = 1; pos <= PREVIOUS_LINK_LENGTH; pos++) if (drawn(pos)) return true;
    return false;
}

/**
 * Deep-copy a patterns map — one fresh row object per line. Shallow is not enough: the grid writes
 * `patterns[pos][day]`, so shared ROW objects let an edit reach into whatever the copy was made from.
 * @param {Record<string, any>|null|undefined} patterns
 * @returns {Record<string, any>}
 */
export function deepCopyPatterns(patterns) {
    /** @type {Record<string, any>} */
    const copy = {};
    for (const [k, v] of Object.entries(patterns || {})) copy[k] = { ...(/** @type {any} */ (v)) };
    return copy;
}

/**
 * A LIVE design read from a Firestore document.
 * @param {string} id
 * @param {Record<string, any>} data
 * @returns {DesignEntry}
 */
export function designFromDoc(id, data) {
    return {
        id,
        name:      String(data?.name ?? '').trim(),
        patterns:  normalisePatterns(data?.patterns || {}),
        window:    normaliseWindow(data?.window),
        updatedAt: data?.updatedAt ?? null,
        updatedBy: data?.updatedBy || '',
        // The CONCURRENCY IDENTITY (v22.18), carried through so the coordinator can arm its
        // baseline from a load without a second read. Absent on every design nobody has saved since
        // — `conflictOf` falls back to the timestamp for those, and `null` is what says so.
        revision:  typeof data?.revision === 'number' ? data.revision : null,
    };
}

/**
 * A DELETED design read from a Firestore document. `deletedAt` passes through as-is, INCLUDING the null a
 * `serverTimestamp()` reads back as on the writing device: `link-designer-deletion.js` counts an unresolved `deletedAt`
 * as deleted (so the design leaves the picker at once), and coercing it here would lose that.
 * @param {string} id
 * @param {Record<string, any>} data
 * @returns {BinEntry}
 */
export function binEntryFromDoc(id, data) {
    return {
        id,
        name:      String(data?.name ?? '').trim(),
        patterns:  normalisePatterns(data?.patterns || {}),
        window:    normaliseWindow(data?.window),
        deletedAt: data?.deletedAt ?? null,
        deletedBy: data?.deletedBy || '',
    };
}

/**
 * The Firestore write body for a design. `updatedAt` is the CALLER's (a `serverTimestamp()` sentinel, or a preserved
 * legacy value) because this module must not import the Firebase SDK — the whole point is loading in Node.
 *
 * `firestore.rules` allows exactly `['name','patterns','updatedAt','updatedBy']` plus the optional deleted pair,
 * `window`, and the store's `revision` — nothing else may be added without the rules moving first, or every save
 * permission-denies.
 *
 * NO FALLBACK NAME (16 Dec 2026): it was `'Design 1'`, unreachable today, and exactly the silent naming
 * link-designer-design-naming.js refuses on principle — a second "Design 1" the duplicate check never saw. A nameless
 * payload is written nameless, and the rules refuse it (`name.size() >= 1`), which the page reports as a failed save.
 * @param {{name?: string, patterns?: Record<string, any>, window?: any}} design
 * @param {{updatedBy: string, updatedAt: any}} meta
 */
export function docPayload(design, { updatedBy, updatedAt }) {
    return {
        name:      design?.name ?? '',
        patterns:  design?.patterns || {},
        window:    normaliseWindow(design?.window),
        updatedAt,
        updatedBy,
    };
}

/**
 * The live, editable copy of a design — what the grid renders and mutates. No `updatedAt`/`updatedBy`: they describe
 * the SAVED document, and on the working copy a sheet prints somebody else's "Last saved by" over your unsaved edits.
 * The coordinator reads them from the `designs[]` entry.
 * @param {{id: string, name?: string, patterns?: Record<string, any>, window?: any, revision?: number|null}} entry
 */
export function workingCopy(entry) {
    return {
        id:       entry.id,
        name:     entry.name ?? '',
        patterns: deepCopyPatterns(entry.patterns),
        window:   normaliseWindow(entry.window),
    };
}

/**
 * Move a live entry into the bin. Patterns are carried, not dropped: a restore is then a
 * field-clearing merge and can never re-upload a stale copy of the design.
 * @param {{id: string, name?: string, patterns?: Record<string, any>, window?: any, revision?: number|null}} entry
 * @param {string} deletedBy
 * @returns {BinEntry}
 */
export function binEntryFrom(entry, deletedBy) {
    return {
        id:        entry.id,
        name:      entry.name ?? '',
        patterns:  entry.patterns || {},
        window:    normaliseWindow(entry.window),
        deletedAt: null,
        deletedBy,
    };
}

/**
 * The live-list entry for a design a WRITE just made live — a create, a copy, a first save, an import or a restore
 * (named `restoredEntryFrom` until 16 Dec 2026, after the one of the five it was written for). The window must come
 * with it, or the next save writes the app default over the boundary the design was built to.
 * @param {BinEntry|{id: string, name?: string, patterns?: Record<string, any>, window?: any, revision?: number|null}} entry
 * @param {{updatedAt: any, updatedBy: string, revision?: number|null}} meta
 * @returns {DesignEntry}
 */
export function liveEntryFrom(entry, { updatedAt, updatedBy, revision = null }) {
    return {
        id:        entry.id,
        name:      entry.name ?? '',
        patterns:  entry.patterns || {},
        window:    normaliseWindow(entry.window),
        updatedAt: updatedAt ?? null,
        updatedBy,
        // Every caller is a WRITE, so it passes the revision it committed. Defaulting to null
        // rather than carrying the bin entry's old one is deliberate: the design has just been
        // written, and claiming the pre-deletion revision would be a baseline for a version that no
        // longer exists (v22.18).
        revision,
    };
}

/**
 * Refresh the live-list entry for the design a save WROTE, from the payload written (mutates it).
 * UNCONDITIONAL for patterns, window and revision — left stale, switching back reverted the grid, rebuilt on
 * the old window, and prompted "someone else saved" about your own save.
 * THE SAVE'S DISPLAY TIME IS A SEPARATE FIELD FROM THE SERVER STAMP: `updatedAt` is also a concurrency
 * BASELINE, so it only takes a server value. A stampless save (read-back failed, or queued offline) records
 * `savedAt`, this device's time, which the DISPLAY reads (`lastSaveTime`) and `baselineFromEntry` reads only
 * to know there WAS an unconfirmed save (baseline unknown). A stamped save clears it. Never reaches Firestore
 * (`docPayload` names its keys).
 * @param {{patterns?: any, window?: any, updatedBy?: string, updatedAt?: any, savedAt?: Date, revision?: number|null}|null|undefined} entry
 * @param {{patterns: Record<string, any>, window: any}|null} written  the payload that went
 * @param {string} by  whoever saved
 * @param {any} updatedAt  the server stamp, or null (a queued write has none yet)
 * @param {number|null} revision
 * @param {Date} [savedAt]  when this device saw the save land — display only, injected for tests
 */
export function recordSave(entry, written, by, updatedAt, revision, savedAt = new Date()) {
    if (!entry || !written) return;
    entry.patterns  = written.patterns;
    entry.window    = written.window;
    entry.updatedBy = by;
    if (updatedAt) { entry.updatedAt = updatedAt; delete entry.savedAt; }
    else entry.savedAt = savedAt;
    entry.revision  = revision;
}

/**
 * "Last saved by …" for the sticky save row. A time alone made a three-day-old save read as today; the date words are
 * `saveWhenWords`, which the masthead pill shares.
 * @param {string|null|undefined} updatedBy
 * @param {Date|null|undefined} when   the save time, or null if unknown
 * @param {Date} [now]                 injected so the today/not-today boundary is testable
 * @returns {string} the label, or '' when there is nothing to say
 */
export function lastSavedLabel(updatedBy, when, now = new Date()) {
    if (!updatedBy) return '';
    if (!when || Number.isNaN(when.getTime())) return `Last saved by ${updatedBy}`;
    const { today, time, date } = saveWhenWords(when, now);
    return today ? `Last saved by ${updatedBy} at ${time}` : `Last saved by ${updatedBy} · ${date} at ${time}`;
}

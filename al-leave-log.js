// @ts-check
/**
 * al-leave-log.js — the Annual Leave sheet's upload log: what earlier logs say about a new file
 * (`judgeUploads`), what a Save's own log lists (`logLists`, `landedWrites`, `logFields`), and what an Undo
 * may take back or put back (`planUndo`). Pure. The plans are al-leave-plan.js's (its header's day table is
 * "(header)" for a KIND of write); the writer is al-leave-save.js (docs/DECISIONS.md → The annual leave
 * uploader).
 *
 * ── EVERY RECORD A SAVE WRITES CARRIES THAT SAVE'S ID ── The log's id is minted before
 * anything is sent and every write carries it (`uploadId`, buildOverrideWrite's third argument;
 * firestore.rules accepts it only on the admin's manual AL). Every other writer drops it, so the first
 * rewrite of the day by anybody removes the mark, and a record still carrying it is that Save's, unchanged —
 * the test behind `landedWrites`, `logLists` and `planUndo`. A log from before the mark (no `writesMarked`)
 * cannot tell its days from a later change: ITS UNDO IS NOT OFFERED and `planUndo` takes nothing back for it
 * (its days are removed by hand in Admin — the side to be wrong on). Such logs go with their year
 * (`pruneUploadLogs`).
 *
 * ── THE LOG IS WRITTEN FROM WHAT THE SERVER SAYS, NOT FROM WHAT WAS SENT ── After a Save every compared
 * person is read again: `inLine` is every sheet leave day then held as leave, `added` only the days the read
 * shows this Save created, still marked. A part with no answer may still have landed, so nothing is assumed.
 * A DAY THE SAVE WAS REFUSED ON IS NEVER ITS OWN: the refusal's days are `exclude`d from what landed, so a
 * receipt never counts a refused day. (A record left by an earlier lost-answer attempt there is not claimed,
 * so Undo keeps it — removable by hand.) A refused part's REMOVALS are claimed only where a record of that
 * part shows it committed (`landedWrites`).
 *
 * ── PROTECTION REACHES ACROSS THE NEW YEAR ── A sheet runs into next January, so `judgeUploads` protects
 * with this year's and last year's logs (`uploadLogYears`; which copy is newer is this year's logs' question
 * alone). SO THE LOGS KEPT ARE THE TWO YEARS THE OLDEST SAVEABLE SHEET READS (`oldestKeptLogYear`): in January
 * last year's sheet can still be saved, and the logs of the year before it protect its first January days. A
 * prune that kept only the saveable years would delete those with the first Save of a new year, and a day
 * cancelled in the app would come back. A sheet older than last year's is a check only (`saveRefusal`).
 *
 * ── A LOG WRITTEN LATE IS ORDERED BY WHEN ITS SAVE BEGAN ── A Save whose read-back failed is logged by the
 * next check (operations-al-save.js → `finishPendingLog`), so the server's `savedAt` can be after a later
 * Save's. Every comparison of a log's time goes through `logBegan` — the earlier of `startedAt` and `savedAt`
 * — so the Undo on offer is the Save the admin made last, and an undo or removal made in between is judged
 * against when the Save happened, not when it was recorded.
 */

import { manualOverrideId } from './override-id.js';
import { tsToMillis } from './override-utils.js';
import { isValidLeaveYear } from './leave-year.js';
import { TIMED_SHIFT } from './al-leave-compare.js';
import { allowanceEntry } from './al-allowance-figures.js';
import { dayKey, parseDayKey, writableDate, saveParts, oldestSaveableYear, LEAVE_TYPE as LEAVE, SHIFT_TYPE as SHIFT } from './al-leave-plan.js';

/** @typedef {import('./al-leave-plan.js').PlannedWrite} PlannedWrite */
/** @typedef {import('./al-leave-plan.js').PersonPlan} PersonPlan */
/** @typedef {import('./al-leave-plan.js').AllowanceWrite} AllowanceWrite */

/** The most days one upload log may list — firestore.rules caps `inLine` at the same figure, and
 *  al-leave-plan.test.mjs reads the rules to hold the two together. */
export const LOG_MAX_DAYS = 4000;
/** The most allowances one upload log may list — firestore.rules caps `allowances` at the same figure. */
export const LOG_MAX_ALLOWANCES = 400;
/** The comparison states where the app holds the sheet's day as leave: the days a log calls in line. */
export const HELD_STATES = Object.freeze(['match', 'carried', 'other-year', 'free-in-app', 'spare-week']);

/** An absence's override type — a data value; staff copy says "absence" (CLAUDE.md). */
const ABSENCE = 'sick';

/**
 * @typedef {{ year: number, fileDigest: string, workbookSha256: string, clerksLastSaved: string,
 *             lastSavedByClerk: boolean|null, savedAt?: any, startedAt?: any, savedBy: string, appVersion: string,
 *             inLine: string[], added: string[], writesMarked?: true, removed?: string[], fromAbsence?: string[],
 *             removedReplaced?: string[], removedYears?: string[], fromShift?: string[], allowances?: string[], undoneAt?: any, undoneBy?: string, undone?: string[],
 *             restored?: string[], id?: string }} UploadLog
 *   `removed`: the days this Save took out (absent on a log from before removals); `restored`: what its Undo put back;
 *   `fromAbsence`: the days of `added` it wrote over an absence (header; absent on a log from before them);
 *   `removedReplaced`: the days of `removed` whose leave was recorded over a swapped or changed day, each
 *   "Name|YYYY-MM-DD|<the type it replaced>" (`planUndo`; absent on a log from before them);
 *   `fromShift`: the days of `added` it wrote over a shift, each "Name|YYYY-MM-DD|<the shift's value>"
 *   (header; absent on a log from before them)
 *   `writesMarked`: every record of this Save carries its id (header); absent on an older log;
 *   `allowances`: each allowance it set, "Name|YYYY|<old>|<new>" (header; absent on a log from before them)
 */

/**
 * The years of upload logs a check of `year`'s sheet reads: that year's and the year before (header).
 * @param {number} year @returns {[number, number]}
 */
export const uploadLogYears = year => [year - 1, year];

/**
 * The oldest year whose upload logs a Save keeps: the oldest year the check of the oldest saveable sheet
 * reads (header). A Save prunes the logs of every year before it (al-leave-save.js → `pruneUploadLogs`).
 * @param {string} todayStr @returns {number}
 */
export const oldestKeptLogYear = todayStr => Math.min(...uploadLogYears(oldestSaveableYear(todayStr)));

/**
 * When a logged Save began, as milliseconds: the earlier of `startedAt` and `savedAt` (header), so a log
 * written late is placed where its Save happened. A fast device clock changes nothing: `startedAt` is
 * used only where it is earlier. 0 when the log has no readable time.
 * @param {{ savedAt?: any, startedAt?: any }} l @returns {number}
 */
export function logBegan(l) {
    const logged = tsToMillis(l?.savedAt);
    const began = tsToMillis(l?.startedAt);
    return began > 0 && logged > 0 ? Math.min(began, logged) : logged;
}

/**
 * What earlier logs (this year's and last year's) say about a new file:
 *   · A copy older than the newest one logged for its year is refused by name. The same copy again is
 *   allowed, so a Save stopped half way is finished by uploading it again.
 *   · `protectedKeys`: every day any log calls in line, less what an undo took back after that log, and less
 *   what a LATER Save removed.
 *   · `undoable`: the Save whose Undo is offered, or null.
 * THE UNDO ON OFFER IS THE LATEST SAVE THAT CHANGED DAYS OR ALLOWANCES (`changedDays`): a swaps-only log has
 * nothing to take back and is passed over (it once hid the earlier Save's Undo); one Undo, none once used (the
 * rules allow one). "Latest" by when it BEGAN (`logBegan`, header). Safe past a
 * later Save, because Undo removes only records still carrying the mark. A pre-mark Save comes back as
 * `unmarked`, so the card can say why there is no Undo.
 * An undo takes its days out of every log written BEFORE it (the Undo removed the day, not somebody in the
 * app); a log after the undo keeps its claim.
 * A LATER SAVE'S REMOVAL likewise leaves every earlier log — else a later sheet that has the day again could
 * never add it back — unless that Save's own Undo put it back (`restored`).
 * @param {{ logs: UploadLog[], file: import('./al-leave-file.js').LeaveFile }} a
 * @returns {{ newest: UploadLog|null, undoable: UploadLog|null, unmarked: UploadLog|null, older: boolean,
 *             protectedKeys: Set<string> }}
 */
export function judgeUploads({ logs, file }) {
    const all = (logs || []).filter(l => l && typeof l.clerksLastSaved === 'string');
    /** Newest first: by the workbook copy, then by when its Save began here (header). @param {UploadLog} a @param {UploadLog} b */
    const newerFirst = (a, b) => (a.clerksLastSaved === b.clerksLastSaved ? logBegan(b) - logBegan(a)
        : a.clerksLastSaved > b.clerksLastSaved ? -1 : 1);
    const ofYear = all.filter(l => l.year === file.year).sort(newerFirst);
    const newest = ofYear[0] ?? null;
    // A Save that removed leave has an Undo too: it puts those days back (owner decision).
    const lastAdding = ofYear.find(l => changedDays(l) > 0) ?? null;
    const saved = file?.source?.clerksLastSaved;
    const older = !!newest && typeof saved === 'string' && saved < newest.clerksLastSaved;
    const undos = all.filter(l => Array.isArray(l.undone) && l.undone.length)
        .map(u => ({ log: u, at: tsToMillis(u.undoneAt), keys: new Set(u.undone) }));
    // Each Save's removals that still stand: what its Undo put back is no removal any more (above).
    const removals = all.filter(l => Array.isArray(l.removed) && l.removed.length)
        .map(r => ({ at: logBegan(r), keys: new Set(/** @type {string[]} */ (r.removed)
            .filter(k => !(Array.isArray(r.restored) && r.restored.includes(k)))) }));
    /** @type {Set<string>} */ const protectedKeys = new Set();
    // Every log given, last year's included (header): its next-January days are this file's first ones.
    for (const l of all) {
        const savedAt = logBegan(l);
        /** @param {string} k */
        const undoneSince = k => undos.some(u => u.keys.has(k) && (u.log === l || (u.at > 0 && savedAt > 0 && u.at > savedAt)));
        /** A later Save removed it (above). @param {string} k */
        const removedLater = k => removals.some(r => r.keys.has(k) && r.at > 0 && savedAt > 0 && r.at > savedAt);
        for (const k of Array.isArray(l.inLine) ? l.inLine : []) if (!undoneSince(k) && !removedLater(k)) protectedKeys.add(k);
    }
    const offered = lastAdding && !('undoneAt' in lastAdding) ? lastAdding : null;
    const marked = offered?.writesMarked === true;
    return { newest, undoable: marked ? offered : null, unmarked: marked ? null : offered, older, protectedKeys };
}

/**
 * How many days a logged Save added and removed, and how many allowances it set — each list counted once,
 * here, for the Undo's question and the summary's line alike.
 * @param {{ added?: unknown, removed?: unknown, allowances?: unknown }|null|undefined} l a log, or the lists `logLists` makes for one
 * @returns {{ added: number, removed: number, allowances: number }}
 */
export const logCounts = (l) => ({ added: Array.isArray(l?.added) ? l.added.length : 0, removed: Array.isArray(l?.removed) ? l.removed.length : 0,
    allowances: Array.isArray(l?.allowances) ? l.allowances.length : 0 });

/**
 * How many days a logged Save added or removed, and allowances it set — what its Undo would take back or put
 * back. A Save that only set an allowance has an Undo too.
 * @param {{ added?: unknown, removed?: unknown, allowances?: unknown }|null|undefined} l a log, or the lists `logLists` makes for one
 * @returns {number}
 */
export const changedDays = (l) => { const c = logCounts(l); return c.added + c.removed + c.allowances; };

/**
 * The upload log's two lists, from what the app holds AFTER the Save: `inLine`, every sheet leave day held as
 * leave; `added`, the days this Save created still its own (fixed id, AL, by `savedBy`, carrying `uploadId`).
 * Sorted, each once.
 * @param {{ after: import('./al-leave-compare.js').PersonComparison[], plans: PersonPlan[],
 *           recordsByName: Map<string, any[]>, savedBy: string, uploadId: string, exclude?: Map<string, string[]>,
 *           attempted?: Map<string, string[]>, unconfirmed?: Map<string, string[]>, allowanceRows?: any[] }} a
 *   `uploadId`: the Save's own id, the log's (`landedWrites`); `exclude`: each person's days the Save was refused on;
 *   `attempted`: each person's days the Save sent or tried (`landedWrites`); `unconfirmed`: the days of a part a stop cut off; `allowanceRows`: the stored allowances
 *   as read after the Save (`landedAllowances`)
 * @returns {{ inLine: string[], added: string[], removed: string[], fromAbsence: string[], removedReplaced: string[], fromShift: string[],
 *             allowances: string[] }}
 *   `removed`: the days a removal of this Save left with no leave record of the ones it read;
 *   `fromAbsence`: the days of `added` it wrote over an absence, so its Undo puts the absence back;
 *   `removedReplaced`: each day of `removed` whose winning leave row carried a `replacedType`, as
 *   "Name|YYYY-MM-DD|<that type>", so its Undo puts the leave back with it; `fromShift`: each day of
 *   `added` it wrote over a shift, as "Name|YYYY-MM-DD|<the shift's value>", so its Undo puts the shift back;
 *   `allowances`: each allowance it set that the read shows landed, as "Name|YYYY|<old>|<new>" (`allowanceEntry`)
 */
export function logLists({ after, plans, recordsByName, savedBy, uploadId, exclude, attempted, unconfirmed, allowanceRows = [] }) {
    const inLine = new Set();
    for (const p of after) {
        for (const d of p.days) if (d.kind === 'leave' && HELD_STATES.includes(d.state)) inLine.add(dayKey(p.name, d.date));
    }
    const added = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ADDING, exclude, attempted, unconfirmed })) {
        for (const date of dates) added.add(dayKey(name, date));
    }
    // Only a day that is in line can have been added: the rules hold `added` to no more than `inLine`.
    for (const k of added) inLine.add(k);
    const removed = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ['remove'], exclude, attempted, unconfirmed })) {
        for (const date of dates) removed.add(dayKey(name, date));
    }
    // Of `removed`, by the same test, so the rules' "no longer than `removed`" holds by construction.
    const removedReplaced = new Set();
    for (const plan of plans) {
        for (const w of plan.writes) {
            const key = dayKey(plan.name, w.date);
            if (w.kind === 'remove' && w.replacedFrom && removed.has(key)) removedReplaced.add(`${key}|${w.replacedFrom}`);
        }
    }
    // Of `added`, by the same test, so the rules' "no more than `added`" holds by construction.
    const fromAbsence = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ['add-over-absence'], exclude, attempted, unconfirmed })) {
        for (const date of dates) fromAbsence.add(dayKey(name, date));
    }
    // And by the same test again, with the shift's value from the write that replaced it.
    const fromShift = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ['add-over-shift'], exclude, attempted, unconfirmed })) {
        const plan = plans.find(p => p.name === name);
        for (const date of dates) {
            const value = plan?.writes.find(w => w.kind === 'add-over-shift' && w.date === date)?.shiftValue;
            // Always a timed value: only a timed shift is asked about (al-leave-compare.js → `shiftQuestion`).
            if (value) fromShift.add(`${dayKey(name, date)}|${value}`);
        }
    }
    const allowances = landedAllowances({ plans, allowanceRows, savedBy, attempted })
        .map(name => allowanceEntry(name, /** @type {AllowanceWrite} */ (plans.find(p => p.name === name)?.allowance)));
    return { inLine: [...inLine].sort(), added: [...added].sort(), removed: [...removed].sort(), fromAbsence: [...fromAbsence].sort(),
        removedReplaced: [...removedReplaced].sort(), fromShift: [...fromShift].sort(), allowances: allowances.sort() };
}

/**
 * The people whose allowance this Save set, as a read after it shows: their document holds the Save's figure,
 * from this file, set by `savedBy` — and the Save tried it (`attempted` carries the person). A stored figure
 * carries no mark of its Save (the rules take none), so it is known by what it holds; a figure set the same
 * way since, by the same admin from the same file, could only be this one again.
 * @param {{ plans: PersonPlan[], allowanceRows: any[], savedBy: string, attempted?: Map<string, string[]> }} a
 * @returns {string[]}
 */
export function landedAllowances({ plans, allowanceRows, savedBy, attempted }) {
    return plans.filter(p => {
        const a = p.allowance;
        if (!a || !attempted?.has(p.name)) return false;
        const row = (allowanceRows || []).find(r => r?.memberName === p.name && r?.year === a.year);
        return !!row && row.allowance === a.next && row.fileDigest === a.fileDigest && row.setBy === savedBy && row.source === 'leave_sheet';
    }).map(p => p.name);
}

/** The kinds of write that create a record, which an Undo may take back — or, over an absence, put the
 *  absence back under; a 'swap' rewrites one. */
const ADDING = ['add', 'add-swapped', 'add-over-absence', 'add-over-shift'];

/**
 * The writes that a post-Save read shows landed as written, by person (fixed id, AL, by `savedBy`, its swap
 * answer, still marked) — what the receipt counts, since a lost-answer Save may have landed whole. `kinds`
 * narrows to record-creating writes; `exclude` drops the refused days.
 * A REMOVAL LANDED ONLY IF IT WAS SENT: it leaves no mark, only absent rows — which a manager's cancellation
 * can also leave, and an Undo would then restore cancelled leave. So a removal counts only on a day in
 * `attempted` (al-leave-save.js); none without it.
 * NOR, IN A REFUSED PART, ONE THE READ CANNOT TELL WAS THE SAVE'S: a part commits whole, so the evidence is a
 * record of the SAME part (`saveParts`) still carrying the mark. Without one the removal is left out — it
 * stays removed; only the Undo loses it.
 * AND THE SAME FOR A PART A STOP CUT OFF: `unconfirmed` names its days; its removals need the same evidence;
 * its adds prove themselves by their own mark (`landedAs`).
 * @param {{ plans: PersonPlan[], recordsByName: Map<string, any[]>, savedBy: string, uploadId: string,
 *           kinds?: string[], exclude?: Map<string, string[]>, attempted?: Map<string, string[]>,
 *           unconfirmed?: Map<string, string[]> }} a  `uploadId`: with none, nothing landed
 * @returns {Map<string, string[]>}
 */
export function landedWrites({ plans, recordsByName, savedBy, uploadId, kinds, exclude, attempted, unconfirmed }) {
    /** @type {Map<string, string[]>} */ const out = new Map();
    for (const plan of plans) {
        const byId = new Map((recordsByName.get(plan.name) ?? []).map(r => [r.id, r]));
        const refused = new Set(exclude?.get(plan.name) ?? []);
        const sent = new Set(attempted?.get(plan.name) ?? []);
        // The part in doubt — refused, or cut off by a stop — and whether a record of it shows it committed (above).
        const doubt = new Set([...refused, ...(unconfirmed?.get(plan.name) ?? [])]);
        const doubtPart = doubt.size ? saveParts(plan.writes).find(part => part.some(w => doubt.has(w.date))) ?? [] : [];
        const partLanded = doubtPart.some(w => markedBy(byId.get(w.fixedId), uploadId));
        const unproven = new Set(partLanded ? [] : doubtPart.map(w => w.date));
        const dates = plan.writes.filter(w => (!kinds || kinds.includes(w.kind)) && !refused.has(w.date)
            && (w.kind === 'remove' ? sent.has(w.date) && !unproven.has(w.date) && w.replaces.every(r => !byId.has(r.id))
                : landedAs(w, byId.get(w.fixedId), plan.name, savedBy, uploadId)))
            .map(w => w.date);
        if (dates.length) out.set(plan.name, dates);
    }
    return out;
}

/** @param {PlannedWrite} w @param {any} r the record read at its fixed id @param {string} name @param {string} savedBy @param {string} uploadId */
const landedAs = (w, r, name, savedBy, uploadId) => markedBy(r, uploadId) && r.type === LEAVE && r.memberName === name
    && r.date === w.date && r.changedBy === savedBy && (r.source ?? '') === 'manual'
    && (r.replacedType ?? null) === (w.fields?.replacedType ?? null);

/**
 * Does `r` still carry the mark of the Save whose id is `id` (header)? Never with no id to look for:
 * a record without a mark must not pass for the mark of a Save that had none.
 * @param {any} r @param {unknown} id @returns {boolean}
 */
const markedBy = (r, id) => typeof id === 'string' && id !== '' && !!r && r.uploadId === id;

/**
 * The upload log's fields, all but the server's `savedAt`. Null when there is nothing to record — no day in
 * line, none removed, no allowance set — or more than a log may hold: the rules would refuse it, and the
 * receipt says so instead. A Save that only removed leave, or only set allowances, holds nothing in line and
 * is still recorded, or it would have no Undo (firestore.rules accepts it).
 * `removed`, `fromAbsence`, `removedReplaced`, `fromShift` and `allowances` go on every log, `[]` when there
 * are none, and `startedAt`, when the Save began (`planUndo` goes from it where it is earlier than `savedAt`)
 * — the page always gives one; a value that is not a real date is left off, as on a log from before it.
 * @param {{ file: import('./al-leave-file.js').LeaveFile, inLine: string[], added: string[], removed?: string[], fromAbsence?: string[], removedReplaced?: string[],
 *           fromShift?: string[], allowances?: string[], savedBy: string, appVersion: string, startedAt?: Date|null }} a
 * @returns {Omit<UploadLog, 'savedAt'>|null}
 */
export function logFields({ file, inLine, added, removed = [], fromAbsence = [], removedReplaced = [], fromShift = [], allowances = [],
    savedBy, appVersion, startedAt = null }) {
    if (!inLine.length && !removed.length && !allowances.length) return null;
    if (inLine.length > LOG_MAX_DAYS || removed.length > LOG_MAX_DAYS || allowances.length > LOG_MAX_ALLOWANCES) return null;
    const saved = file?.source?.clerksLastSaved;
    if (typeof saved !== 'string') return null;
    return { year: file.year, fileDigest: file.digest, workbookSha256: file.source.sha256, clerksLastSaved: saved,
        lastSavedByClerk: typeof file.source.lastSavedByClerk === 'boolean' ? file.source.lastSavedByClerk : null,
        savedBy, appVersion, inLine, added, writesMarked: true, removed, fromAbsence, removedReplaced, fromShift, allowances,
        ...(startedAt instanceof Date && Number.isFinite(startedAt.getTime()) ? { startedAt } : {}) };
}

/**
 * A log's list of "Name|YYYY-MM-DD|value" entries, by day. An entry that does not parse, or whose value is not one, is no
 * entry. Read only by a day's own key, so an entry for a day the log does not list can put nothing back.
 * @param {unknown} list @param {RegExp} value @returns {Map<string, string>}
 */
function entriesOf(list, value) {
    /** @type {Map<string, string>} */ const out = new Map();
    for (const entry of Array.isArray(list) ? list : []) {
        const m = /^(.+\|\d{4}-\d{2}-\d{2})\|(.+)$/.exec(typeof entry === 'string' ? entry : '');
        if (m && value.test(m[2])) out.set(m[1], m[2]);
    }
    return out;
}

/** One log, read for its Undo: from when its Save began (`savedAt`), and what each day's entries say (`planUndo`).
 *  @param {UploadLog} log @param {string} undoneBy */
function readForUndo(log, undoneBy) {
    return {
        log, undoneBy,
        // From when the Save BEGAN, where the log says (`startedAt`): a log written late, from a later check, has a
        // `savedAt` after changes made in between. The earlier of the two, so a fast clock changes nothing (`logBegan`, header).
        savedAt: logBegan(log),
        fromAbsence: new Set(Array.isArray(log.fromAbsence) ? log.fromAbsence : []),
        // Each added day's shift, and what each removed day's leave replaced (`planUndo`). A shift is bounded as firestore.rules
        // bounds its value (`TIMED_SHIFT`): one the rules would refuse is as no entry, so its day is deleted, not sent to a refusal.
        shiftOf: entriesOf(log.fromShift, TIMED_SHIFT), replacedOf: entriesOf(log.removedReplaced, /^[a-z_]+$/),
        // The year each returned day was paid from, where the log keeps one per day (`leaveMoves`: one person's days can span
        // two sheets' years); otherwise the log's own `year` stands.
        yearOf: entriesOf(log.removedYears, /^\d{4}$/),
    };
}
/** @typedef {ReturnType<typeof readForUndo>} Undoing */
/** @typedef {{ key: string, name: string, date: string, fixedId: string, onDay: any[] }} UndoDay  a day the log lists, with its records now */

/** Stamped after the Save, or with no stamp to tell (`planUndo`). @param {Undoing} undoing @param {{ createdAt?: unknown }|null|undefined} r */
const writtenSince = ({ savedAt }, r) => { const at = tsToMillis(r?.createdAt); return !(at > 0) || !(savedAt > 0) || at > savedAt; };

/** @param {{ source?: string }} r */
const isManual = r => (r.source ?? '') === 'manual';

/** One day put back, at its fixed id, as Admin's own cards write it. @param {'add'|'reabsence'|'reshift'} kind @param {UndoDay} day @param {PlannedWrite['shown']} shown
 *  @param {string} undoneBy @param {{ type: string, value: string, replacedType: string|null, leaveYear: number|null }} what @returns {PlannedWrite} */
function putBack(kind, { name, date, fixedId }, shown, undoneBy, { type, value, replacedType, leaveYear }) {
    return { kind, date, fixedId, shown, replaces: [],
        fields: { memberName: name, date, type, value, note: '', source: 'manual', changedBy: undoneBy, replacedType, leaveYear } };
}

/** A day the Save REMOVED: put back, already back, or kept as it is now. @param {Undoing} undoing @param {UndoDay} day @returns {[string, any]} which list, and what joins it */
function undoRemoved(undoing, day) {
    const { log, undoneBy, replacedOf, yearOf } = undoing, { key, date, fixedId, onDay } = day;
    // This Undo's own restore, from a press cut short (`planUndo`): plain manual leave carrying the log's mark.
    const back = onDay.find(r => r.id === fixedId && r.type === LEAVE && isManual(r) && markedBy(r, log.id));
    if (back && onDay.every(r => r === back || !writtenSince(undoing, r))) return ['already', key];
    if (onDay.some(r => writtenSince(undoing, r))) return ['kept', key];
    const year = Number(yearOf.get(key) ?? log.year);
    return ['restore', putBack('add', day, null, undoneBy,
        { type: LEAVE, value: 'AL', replacedType: replacedOf.get(key) ?? null, leaveYear: isValidLeaveYear(date, year) ? year : null })];
}

/** A day the Save ADDED: taken back, put back under the absence or shift it replaced, already so, gone, or kept.
 *  @param {Undoing} undoing @param {UndoDay} day @returns {[string, any]} which list, and what joins it */
function undoAdded(undoing, day) {
    const { log, undoneBy, savedAt, fromAbsence, shiftOf } = undoing, { key, name, date, fixedId, onDay } = day;
    const r = onDay.find(x => x?.id === fixedId), shift = shiftOf.get(key);
    if (!r) return ['gone', key];
    if (r.type === LEAVE && r.memberName === name && r.date === date && isManual(r) && r.changedBy === log.savedBy && markedBy(r, log.id)) {
        // The absence, or the shift, the Save's leave replaced, put back at the fixed id (`planUndo`). `shown` is the leave
        // row, which the checked commit requires to be there still, unchanged.
        if (fromAbsence.has(key)) return ['reabsence', putBack('reabsence', day, r, undoneBy,
            { type: ABSENCE, value: 'SICK', replacedType: r.replacedType && r.replacedType !== ABSENCE ? r.replacedType : null, leaveYear: null })];
        if (shift !== undefined) return ['reshift', putBack('reshift', day, r, undoneBy, { type: SHIFT, value: shift, replacedType: null, leaveYear: null })];
        return ['remove', r];
    }
    // An earlier press's own rewrite, which carries no mark, known by its shape (`planUndo`).
    const rewritten = isManual(r) && r.changedBy === undoneBy && savedAt > 0 && tsToMillis(r.createdAt) > savedAt
        && onDay.every(x => x === r || !writtenSince(undoing, x));
    if (rewritten && shift !== undefined && r.type === SHIFT && r.value === shift) return ['alreadyShift', key];
    if (rewritten && fromAbsence.has(key) && r.type === ABSENCE) return ['alreadyAbsent', key];
    return ['kept', key];
}

/**
 * What an Undo of `log` may take back: each day the Save ADDED whose record is still its own (fixed id, AL,
 * by the log's author, carrying the log's id). Rewritten since → kept; gone → neither. A pre-mark log takes
 * NOTHING back (the second lock behind withholding its Undo). A 'swap' is never undone: the rules stamp every
 * write afresh, so a "restored" record would be a new one claiming to be the old.
 * AND IT PUTS BACK WHAT THE SAVE REMOVED (owner decision), each day nobody has written since, as Admin's
 * leave card writes it. A removed next-January day charged to the sheet's year (al-leave-compare.js →
 * "App-only leave") comes back charged there. Lost: author, time and note.
 * LEAVE OVER A SWAPPED OR CHANGED DAY COMES BACK WITH WHAT IT REPLACED: a `removedReplaced` entry
 * ("Name|YYYY-MM-DD|<type>") restores that `replacedType`, so it still costs a day. An unparseable entry, or
 * one naming a day not in `removed`, is IGNORED — the list can never put back a day the Save did not remove.
 * "WRITTEN SINCE" MEANS SINCE THE SAVE: an older record surfacing once the leave goes (a roster-upload shift)
 * does not block the restore; a record blocks only if stamped after `savedAt`, or unreadably stamped (the
 * safe side). The restore is still checked.
 * A RESTORE CARRIES THE LOG'S OWN MARK, so an Undo cut short is finished by pressing again: a day already
 * back as marked plain leave with nothing since is `already` (unmarked, it read as "changed since" and a
 * removing Save's Undo could never finish).
 * LEAVE WRITTEN OVER AN ABSENCE GOES BACK TO THE ABSENCE (owner decision): a `fromAbsence` day still the
 * Save's own is REWRITTEN at its fixed id as Admin's absence card writes one (`recordRangeOverrides`) —
 * manual, by whoever undoes it, no note, no `leaveYear`, NO mark (the rules take `uploadId` on AL alone),
 * keeping the leave's `replacedType` so a swapped shift underneath survives. A log without `fromAbsence`
 * takes every day back as before. With no mark, a repeat press knows its own rewrite by SHAPE
 * (`alreadyAbsent`); somebody else's absence there is kept.
 * LEAVE WRITTEN OVER A SHIFT GOES BACK TO THE SHIFT (owner decision), the same way, from `fromShift`
 * ("Name|YYYY-MM-DD|HH:MM-HH:MM"), with no `replacedType`. A ROSTER-UPLOAD SHIFT COMES BACK AS A MANUAL ONE,
 * so it now outranks the next upload of its week. An entry that is not a timed shift is as none (the day is
 * deleted). Repeat press: `alreadyShift`.
 * @param {{ log: UploadLog, recordsByName: Map<string, any[]>, undoneBy?: string }} a
 * @returns {{ remove: any[], kept: string[], gone: string[], restore: PlannedWrite[], already: string[],
 *             reabsence: PlannedWrite[], alreadyAbsent: string[], reshift: PlannedWrite[], alreadyShift: string[] }}
 *   `remove`: the rows to delete, as read; `restore`: the removed days to write back; `already`: the removed
 *   days an earlier press of this Undo put back; `reabsence`: the added days to rewrite as the absence they
 *   replaced; `alreadyAbsent`: those an earlier press rewrote; `reshift` and `alreadyShift`: the same for a shift
 */
export function planUndo({ log, recordsByName, undoneBy = '' }) {
    /** @type {ReturnType<typeof planUndo>} */
    const plan = { remove: [], kept: [], gone: [], restore: [], already: [], reabsence: [], alreadyAbsent: [], reshift: [], alreadyShift: [] };
    const undoing = readForUndo(log, undoneBy);
    /** @param {string[]|undefined} keys @param {typeof undoAdded} judge @param {(date: string) => boolean} [may] */
    const each = (keys, judge, may = () => true) => {
        for (const key of keys ?? []) {
            const day = parseDayKey(key);
            if (!day || !may(day.date)) continue;
            const onDay = (recordsByName.get(day.name) ?? []).filter(x => x?.date === day.date && x?.memberName === day.name);
            const [list, what] = judge(undoing, { key, ...day, fixedId: manualOverrideId(day.name, day.date), onDay });
            /** @type {any[]} */ (plan[/** @type {keyof typeof plan} */ (list)]).push(what);
        }
    };
    each(log.removed, undoRemoved, writableDate);
    each(log.added, undoAdded);
    return plan;
}

// @ts-check
/**
 * al-leave-log.js — the Annual Leave sheet's upload log: what the logs already written say about a new
 * file (`judgeUploads`), what a Save's own log lists (`logLists`, `landedWrites`, `logFields`), and what
 * an Undo of it may take back or put back (`planUndo`). Phase 2b of the annual leave uploader
 * (docs/DECISIONS.md → The annual leave uploader). Pure: no DOM, no Firebase. What one Save writes, person
 * by person, is al-leave-plan.js's, and this module reads its plans; the writer is al-leave-save.js.
 *
 * Moved out of al-leave-plan.js verbatim (30 Nov 2026), its three sections below with it. Where a comment
 * here says "(header)" of a KIND of write or a question — `fromAbsence`, `fromShift`, `removedReplaced`,
 * an allowance — it is al-leave-plan.js's header, whose day table says what each kind writes; where it
 * says it of the mark, the log or the New Year, it is this one.
 *
 * ── EVERY RECORD A SAVE WRITES CARRIES THAT SAVE'S ID (external review, 15 Nov 2026) ────────────
 *
 * The upload log's id is minted before anything is sent, and every write carries it (`uploadId`,
 * buildOverrideWrite's third argument; firestore.rules takes it only on manual annual leave written by
 * the admin). Every other writer builds its record without it, so the mark goes with the first rewrite
 * of the day by anybody — a colleague, the same admin in Admin or in another tab, a leave-year move —
 * and a record still carrying it is that Save's write, unchanged. That is how a day is known to be the
 * Save's everywhere below: what landed (`landedWrites`), what the log calls added (`logLists`) and what
 * an Undo may take back (`planUndo`).
 *
 * It replaced a judgement by date. The log is written last, after the records and a read of them, and
 * the first rule took any record its author wrote no later than the log for the Save's own — so a change
 * the same admin made in the gap between the Save and its log was undone with it. A log written before
 * the mark (no `writesMarked`: a Save before v26.15, 15 Nov 2026) has no marked records, so nothing can
 * tell its days from a change made since. ITS UNDO IS NOT OFFERED, and `planUndo` takes nothing back for
 * it (review, 18 Nov 2026): judged by date, as it was until then, it took back the very change the mark
 * exists to protect. Its days are removed by hand in Admin instead — the side to be wrong on (below).
 * Such logs go with their year (al-leave-save.js → `pruneUploadLogs`).
 *
 * ── THE LOG IS WRITTEN FROM WHAT THE SERVER SAYS, NOT FROM WHAT WAS SENT ────────────────────────
 *
 * After a Save the app reads every compared person again, and `logLists` builds the upload log from
 * that read: `inLine` is every sheet leave day the app then holds as leave, and `added` only the days
 * the read shows this Save created, still carrying its id. A part that ended with no answer from the
 * server may still have landed, so nothing about it is assumed either way.
 *
 * A DAY THE SAVE WAS REFUSED ON IS NEVER ITS OWN (review, 15 Nov 2026). The admin's own booking of the
 * same day, made by hand after the check, is the Save's record field for field but for the id it lacks.
 * The refusal names the days that had changed, and those are `exclude`d from what landed too, so a
 * receipt never counts a day for a person it says was refused. (A part refused on a re-run, after an
 * attempt whose answer was lost, can leave the Save's own record on such a day. It is not claimed, so an
 * Undo keeps it: the side to be wrong on, since a day kept can be removed by hand and one undone is gone.)
 * A refused part's other REMOVALS are claimed only where a record of that part shows it committed (`landedWrites`).
 *
 * ── PROTECTION REACHES ACROSS THE NEW YEAR ──────────────────────────────────────────────────────
 *
 * Each year's sheet runs into the first days of the next January, so last year's log can call a day
 * of this file in line. `judgeUploads` takes every log it is given for protection, and the card reads
 * last year's with this year's; which copy is newer is still this year's logs' question alone. And a
 * sheet for a year before last is a check only: its logs are deleted by every Save (`pruneUploadLogs`),
 * so its own log would go the moment it was written, and with it the protection.
 */

import { manualOverrideId } from './override-id.js';
import { tsToMillis } from './override-utils.js';
import { isValidLeaveYear } from './leave-year.js';
import { TIMED_SHIFT } from './al-leave-compare.js';
import { allowanceEntry } from './al-allowance-figures.js';
import { dayKey, parseDayKey, writableDate, saveParts } from './al-leave-plan.js';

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

const LEAVE = 'annual_leave';
/** An absence's override type — a data value; staff copy says "absence" (CLAUDE.md). */
const ABSENCE = 'sick';
/** A worked shift's override type. */
const SHIFT = 'shift';

/**
 * @typedef {{ year: number, fileDigest: string, workbookSha256: string, clerksLastSaved: string,
 *             lastSavedByClerk: boolean|null, savedAt?: any, startedAt?: any, savedBy: string, appVersion: string,
 *             inLine: string[], added: string[], writesMarked?: true, removed?: string[], fromAbsence?: string[],
 *             removedReplaced?: string[], fromShift?: string[], allowances?: string[], undoneAt?: any, undoneBy?: string, undone?: string[],
 *             restored?: string[], id?: string }} UploadLog
 *   `removed`: the days this Save took out (absent on a log from before removals); `restored`: what its Undo put back;
 *   `fromAbsence`: the days of `added` it wrote over an absence (header; absent on a log from before them);
 *   `removedReplaced`: the days of `removed` whose leave was recorded over a swapped or changed day, each
 *   "Name|YYYY-MM-DD|<the type it replaced>" (`planUndo`; absent on a log from before them);
 *   `fromShift`: the days of `added` it wrote over a shift, each "Name|YYYY-MM-DD|<the shift's value>"
 *   (header; absent on a log from before them)
 *   `writesMarked`: every record of this Save carries its id (header); absent on a log from v26.13;
 *   `allowances`: each allowance it set, "Name|YYYY|<old>|<new>" (header; absent on a log from before them)
 */

/**
 * What the logs already written say about a new file (header): whether it may be saved at all, and
 * which days earlier Saves brought into line. `logs` are this year's and last year's (header).
 *   · A copy saved BEFORE the newest one logged for its year is refused by name. The same copy again
 *     is allowed: what its last Save wrote shows as already right, so a Save that stopped half way is
 *     finished by uploading it again.
 *   · `protectedKeys`: every day any log calls in line, less what an undo took back AFTER that log was
 *     written — its own, or a later one's — and less what a LATER Save removed (both below).
 *   · `undoable`: the Save whose Undo is offered, or null (below).
 *
 * ── THE UNDO ON OFFER IS THE LATEST SAVE THAT ADDED LEAVE (review of v26.22) ─────────────────────
 *
 * A Save where only rewrites landed (swaps) is logged, for its days in line and its copy of the
 * workbook, with nothing `added` — so it has no Undo of its own, and as the newest log it took the
 * earlier Save's Undo off the screen. A log that added nothing is now passed over; nothing further
 * back is: one Undo, of the latest Save that added leave, and none once that is undone (the rules let
 * a log be undone once). Taking it back past a later Save is safe because an Undo removes only a record
 * still carrying its Save's mark (`planUndo`), and a later swap rewrites the record without it. A Save
 * from before the mark is that Save all the same, but its Undo is withheld (header): it comes back as
 * `unmarked`, so the card can name it and say why there is no Undo, rather than show nothing.
 *
 * And the later log still calls the undone days in line, which protected them as "removed in the app
 * since" — so an undo takes a day out of every log written BEFORE it, as it always took it out of its
 * own: the Undo removed the day, not somebody in the app. A log written after the undo keeps its claim.
 *
 * THE SAME FOR A LATER SAVE'S REMOVAL. A day a log called in line that a later Save then REMOVED (it
 * lists the day in `removed`) was taken out by the uploader, because the sheet had lost it — not by
 * somebody in the app. Protected, a later copy of the sheet that has the day again could never add it
 * back: it would be shown as "removed in the app since" for good. So such a day leaves every log saved
 * before that Save — unless that Save's own Undo put it back (`restored`), which withdrew the removal and
 * leaves the earlier claim standing.
 * @param {{ logs: UploadLog[], file: any }} a
 * @returns {{ newest: UploadLog|null, undoable: UploadLog|null, unmarked: UploadLog|null, older: boolean, sameFile: boolean,
 *             protectedKeys: Set<string> }}
 */
export function judgeUploads({ logs, file }) {
    const all = (logs || []).filter(l => l && typeof l.clerksLastSaved === 'string');
    /** Newest first: by the workbook copy, then by when it was saved here. @param {UploadLog} a @param {UploadLog} b */
    const newerFirst = (a, b) => (a.clerksLastSaved === b.clerksLastSaved ? tsToMillis(b.savedAt) - tsToMillis(a.savedAt)
        : a.clerksLastSaved > b.clerksLastSaved ? -1 : 1);
    const ofYear = all.filter(l => l.year === file.year).sort(newerFirst);
    const newest = ofYear[0] ?? null;
    // A Save that removed leave has an Undo too: it puts those days back (owner, 29 Nov 2026).
    const lastAdding = ofYear.find(l => changedDays(l) > 0) ?? null;
    const saved = file?.source?.clerksLastSaved;
    const older = !!newest && typeof saved === 'string' && saved < newest.clerksLastSaved;
    const undos = all.filter(l => Array.isArray(l.undone) && l.undone.length)
        .map(u => ({ log: u, at: tsToMillis(u.undoneAt), keys: new Set(u.undone) }));
    // Each Save's removals that still stand: what its Undo put back is no removal any more (above).
    const removals = all.filter(l => Array.isArray(l.removed) && l.removed.length)
        .map(r => ({ at: tsToMillis(r.savedAt), keys: new Set(/** @type {string[]} */ (r.removed)
            .filter(k => !(Array.isArray(r.restored) && r.restored.includes(k)))) }));
    /** @type {Set<string>} */ const protectedKeys = new Set();
    // Every log given, last year's included (header): its next-January days are this file's first ones.
    for (const l of all) {
        const savedAt = tsToMillis(l.savedAt);
        /** @param {string} k */
        const undoneSince = k => undos.some(u => u.keys.has(k) && (u.log === l || (u.at > 0 && savedAt > 0 && u.at > savedAt)));
        /** A later Save removed it (above). @param {string} k */
        const removedLater = k => removals.some(r => r.keys.has(k) && r.at > 0 && savedAt > 0 && r.at > savedAt);
        for (const k of Array.isArray(l.inLine) ? l.inLine : []) if (!undoneSince(k) && !removedLater(k)) protectedKeys.add(k);
    }
    const offered = lastAdding && !('undoneAt' in lastAdding) ? lastAdding : null;
    const marked = offered?.writesMarked === true;
    return { newest, undoable: marked ? offered : null, unmarked: marked ? null : offered,
        older, sameFile: ofYear.some(l => l.fileDigest === file?.digest), protectedKeys };
}

/**
 * How many days a logged Save added or removed, and allowances it set — what its Undo would take back or put
 * back. A Save that only set an allowance has an Undo too.
 * @param {{ added?: unknown, removed?: unknown, allowances?: unknown }|null|undefined} l a log, or the lists `logLists` makes for one
 * @returns {number}
 */
export const changedDays = (l) => (Array.isArray(l?.added) ? l.added.length : 0) + (Array.isArray(l?.removed) ? l.removed.length : 0)
    + (Array.isArray(l?.allowances) ? l.allowances.length : 0);

/**
 * The two lists of an upload log, built from the comparison of what the app holds AFTER the Save
 * (header): `inLine`, every sheet leave day of every compared person the app now holds as leave; and
 * `added`, the days of `plans` this Save created that the read shows are still its own record — at
 * the fixed id, annual leave, written by `savedBy`, carrying the Save's `uploadId`. Sorted, each once.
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
 * The writes of `plans` that a read made after the Save shows landed as written, by person: the
 * record at the write's fixed id is annual leave for that person and day, written by `savedBy` as
 * Admin's leave card writes it, with the write's own swap answer, and still carries the Save's
 * `uploadId` (header). It is what the receipt counts once the server has been read, because a Save
 * whose answer was lost on the way back may have landed whole, and "Nothing was saved" would then be
 * untrue (14 Nov 2026). `kinds` narrows it to the writes that create a record (`logLists`); `exclude`
 * takes out the days the Save was refused on, whatever the read finds there (header).
 *
 * A REMOVAL LANDED ONLY IF IT WAS SENT (30 Nov 2026). A removal writes no record to carry the Save's mark,
 * so it is known only by its rows being gone — and a part never sent (after a refusal stopped its person,
 * or a stop ended the Save) has rows that can be gone too: deleted in Admin meanwhile, by a manager who
 * cancelled the leave. Logged as the Save's, its Undo would put the cancelled leave back. So a removal counts
 * only on a day in `attempted`, the days the Save sent or tried (al-leave-save.js → `attempted`); with no
 * `attempted`, none does — the side to be wrong on, since a day left out of the log stays removed, as the sheet says.
 *
 * NOR, IN A REFUSED PART, ONE THE READ CANNOT TELL WAS THE SAVE'S (review, 30 Nov 2026). The part is in `attempted`
 * whole, `exclude` only the days its refusal named, so an unnamed removal whose leave a manager cancelled before
 * the read was logged, and its Undo put the leave back. A part commits whole (one transaction) and a removal
 * leaves nothing to mark, so the evidence is a record of the SAME part (`saveParts`) still carrying this Save's
 * `uploadId`: the part committed on an attempt whose answer was lost. Without one the removal is left out — it
 * stays removed, only the Undo loses it: the header's trade-off for the days a re-run's refusal names.
 *
 * AND THE SAME FOR A PART A STOP CUT OFF (review, 1 Dec 2026) — offline, unconfirmed or failed, its answer never
 * came, so it is in `attempted` and may or may not have committed. `unconfirmed` names its days; its removals
 * need the same evidence. Its adds are not excluded: each proves itself by its own mark (`landedAs`).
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
 * line, none removed, no allowance set — or more than a log may hold: the rules would refuse it, and the receipt
 * says so instead. A Save that only removed leave, or only set allowances, holds nothing in line and is still
 * recorded, or it would have no Undo (review, 1 Dec 2026; firestore.rules accepts it from v27.76).
 * `removed`, `fromAbsence`, `removedReplaced`, `fromShift` and `allowances` go on every log, `[]` when there are none,
 * and `startedAt`, when the Save began (`planUndo` goes from it where it is earlier than `savedAt`) — the page always
 * gives one; a value that is not a real date is left off, as on a log from before it.
 * @param {{ file: any, inLine: string[], added: string[], removed?: string[], fromAbsence?: string[], removedReplaced?: string[],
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
 * What an Undo of `log` may take back (header): each day the Save ADDED whose record is still
 * the Save's own — at the fixed id, annual leave, written by the log's author, and still carrying the
 * log's id (header). A day rewritten since, by anybody, has lost the mark and is kept; a day already
 * gone is neither. So a log written before the mark (no `writesMarked`) takes NOTHING back: its
 * records carry no id, so none is still its own, and every day it added that is still there is kept
 * (header: its Undo is not offered either — this is the second lock behind that one). A rewrite of a
 * stored day ('swap') is never undone: the rules stamp every write afresh, so a "restored" record
 * would be a new one claiming to be the old.
 *
 * AND IT PUTS BACK WHAT THE SAVE REMOVED (owner, 29 Nov 2026), each day that nobody has written since
 * (below): a day anybody has written since — leave booked again, a shift — is theirs, and kept.
 * A removed day comes back as leave, as Admin's leave card writes it. The Save only ever removed leave
 * with no `leaveYear` other than the sheet's own year (al-leave-compare.js → "App-only leave"). That one
 * is a next-January day charged to the sheet's year, so it comes back charged there too: restored on its
 * own year, the Undo would move a day of allowance into the next. What is lost is who wrote it and when,
 * and its note.
 *
 * LEAVE RECORDED OVER A SWAPPED OR CHANGED DAY COMES BACK WITH WHAT IT REPLACED (owner, 29 Nov 2026). A
 * day the log lists in `removedReplaced` ("Name|YYYY-MM-DD|<type>") is restored carrying that
 * `replacedType`, so a day put back over a swap still costs a day; every other removed day comes back
 * plain, as before. An entry that does not parse, or names a day not in `removed`, is IGNORED: its day,
 * if it was removed, comes back as plain leave, exactly as from a log written before the list. So the
 * list can only say what a removed day replaced; it can never put back a day the Save did not remove.
 *
 * "WRITTEN SINCE" MEANS SINCE THE SAVE. The Save removed only the day's leave, so an older record under
 * it — a roster-upload shift, say — can surface once the leave goes. That record was there before the
 * Save, and nobody wrote it since: it must not keep the day from coming back. So a record blocks the
 * restore only when it was stamped after the log's `savedAt`, or when its stamp cannot be read (a record
 * still being written): the safe side. The restore itself is checked as before, so one sitting at the
 * fixed id still refuses it.
 *
 * A RESTORE CARRIES THE LOG'S OWN MARK (`uploadId`, al-leave-save.js), so an Undo cut short after it put
 * days back and before it marked the log is finished by pressing it again: a removed day whose record at
 * the fixed id is that plain leave, still carrying the mark, with nothing written beside it since, is
 * ALREADY back (`already`). Nothing is written for it, and it counts as put back. Unmarked, it read as
 * "changed since", the second press kept it, and an Undo of a Save that only removed could never finish.
 *
 * LEAVE WRITTEN OVER AN ABSENCE GOES BACK TO THE ABSENCE (owner, 29 Nov 2026). An added day the log lists
 * in `fromAbsence`, whose record is still the Save's own, is REWRITTEN at its fixed id as an absence, as
 * Admin's absence card writes one (admin-overrides.js → `recordRangeOverrides`): manual, by whoever
 * undoes it, no note, no `leaveYear`, and NO mark — the rules take `uploadId` on annual leave alone. Its
 * `replacedType` is the leave's, which `nextReplacedType` carried through the absence, so a swapped shift
 * underneath survives the round trip; the leave's 'sick' is the absence itself, and goes. Deleted instead,
 * the day would read as the pattern, and the absence would be lost. What is lost is who first recorded the
 * absence, when, and its note. A log with no `fromAbsence` (a Save before them) takes every day back as
 * before. Since the absence carries no mark, a press after one cut short knows its own rewrite by SHAPE
 * (`alreadyAbsent`): a manual absence at the fixed id written since the Save by whoever presses now, with
 * nothing else written on the day since. Somebody else's absence there is kept, as a change since.
 *
 * LEAVE WRITTEN OVER A SHIFT GOES BACK TO THE SHIFT (owner, 29 Nov 2026), the same way. An added day the
 * log lists in `fromShift` ("Name|YYYY-MM-DD|HH:MM-HH:MM"), whose record is still the Save's own, is
 * REWRITTEN at its fixed id as that shift: manual, by whoever undoes it, no note, no `replacedType`, no
 * `leaveYear`, and NO mark. A SHIFT THE ROSTER UPLOAD WROTE COMES BACK AS A MANUAL ONE: the Save deleted the
 * upload's record, and an Undo writes at the fixed id as Admin does, so the day now outranks the next
 * upload of its week. What is lost is who first recorded the shift, when, and its note. An entry that does
 * not parse, or whose value is not a timed shift, is as no entry: that day is deleted, as before. A press
 * after one cut short knows its own rewrite by shape (`alreadyShift`), as for an absence.
 * @param {{ log: UploadLog, recordsByName: Map<string, any[]>, undoneBy?: string }} a
 * @returns {{ remove: any[], kept: string[], gone: string[], restore: PlannedWrite[], already: string[],
 *             reabsence: PlannedWrite[], alreadyAbsent: string[], reshift: PlannedWrite[], alreadyShift: string[] }}
 *   `remove`: the rows to delete, as read; `restore`: the removed days to write back; `already`: the removed
 *   days an earlier press of this Undo put back; `reabsence`: the added days to rewrite as the absence they
 *   replaced; `alreadyAbsent`: those an earlier press rewrote; `reshift` and `alreadyShift`: the same for a shift
 */
export function planUndo({ log, recordsByName, undoneBy = '' }) {
    /** @type {any[]} */ const remove = [];
    /** @type {string[]} */ const kept = [];
    /** @type {string[]} */ const gone = [];
    /** @type {PlannedWrite[]} */ const restore = [];
    /** @type {string[]} */ const already = [];
    /** @type {PlannedWrite[]} */ const reabsence = [];
    /** @type {string[]} */ const alreadyAbsent = [];
    /** @type {PlannedWrite[]} */ const reshift = [];
    /** @type {string[]} */ const alreadyShift = [];
    const fromAbsence = new Set(Array.isArray(log.fromAbsence) ? log.fromAbsence : []);
    // Each added day's shift (above): only an entry that parses with a timed value; anything else is no entry.
    /** @type {Map<string, string>} */ const shiftOf = new Map();
    for (const entry of Array.isArray(log.fromShift) ? log.fromShift : []) {
        // Bounded as firestore.rules bounds a shift's value (`TIMED_SHIFT`): an entry the rules would refuse to
        // write back is as no entry, so its day is deleted, as before, rather than sent to a refusal.
        const m = /^(.+\|\d{4}-\d{2}-\d{2})\|(.+)$/.exec(typeof entry === 'string' ? entry : '');
        if (m && TIMED_SHIFT.test(m[2])) shiftOf.set(m[1], m[2]);
    }
    // What each removed day's leave replaced (above): only an entry that parses. One naming a day not in
    // `removed` is never read — the restore below asks this only of `removed`'s own
    // keys — so it can never put back a day the Save did not remove (mutation check, 29 Nov 2026: a
    // filter on `removed` here decided nothing, and went).
    /** @type {Map<string, string>} */ const replacedOf = new Map();
    for (const entry of Array.isArray(log.removedReplaced) ? log.removedReplaced : []) {
        const m = /^(.+\|\d{4}-\d{2}-\d{2})\|([a-z_]+)$/.exec(typeof entry === 'string' ? entry : '');
        if (m) replacedOf.set(m[1], m[2]);
    }
    // From when the Save BEGAN, where the log says (`startedAt`): a log written late, from a later check, has a
    // `savedAt` after changes made in between. The earlier of the two, so a fast clock changes nothing (firestore.rules).
    const logged = tsToMillis(log.savedAt);
    const began = tsToMillis(log.startedAt);
    const savedAt = began > 0 && logged > 0 ? Math.min(began, logged) : logged;
    /** Stamped after the Save, or with no stamp to tell (above). @param {any} r */
    const writtenSince = r => !(tsToMillis(r?.createdAt) > 0) || !(savedAt > 0) || tsToMillis(r.createdAt) > savedAt;
    for (const key of log.removed ?? []) {
        const day = parseDayKey(key);
        if (!day || !writableDate(day.date)) continue;
        const fixedId = manualOverrideId(day.name, day.date);
        const onDay = (recordsByName.get(day.name) ?? []).filter(x => x?.date === day.date && x?.memberName === day.name);
        // This Undo's own restore, from a press cut short (above): plain manual leave carrying the log's mark.
        const back = onDay.find(r => r.id === fixedId && r.type === LEAVE && (r.source ?? '') === 'manual' && markedBy(r, log.id));
        if (back && onDay.every(r => r === back || !writtenSince(r))) { already.push(key); continue; }
        if (onDay.some(writtenSince)) { kept.push(key); continue; }
        restore.push({ kind: 'add', date: day.date, fixedId, shown: null, replaces: [],
            fields: { memberName: day.name, date: day.date, type: LEAVE, value: 'AL', note: '', source: 'manual',
                changedBy: undoneBy, replacedType: replacedOf.get(key) ?? null, leaveYear: isValidLeaveYear(day.date, log.year) ? log.year : null } });
    }
    for (const key of log.added ?? []) {
        const day = parseDayKey(key);
        if (!day) continue;
        const fixedId = manualOverrideId(day.name, day.date);
        const onDay = (recordsByName.get(day.name) ?? []).filter(x => x?.date === day.date && x?.memberName === day.name);
        const r = onDay.find(x => x?.id === fixedId);
        if (!r) { gone.push(key); continue; }
        const own = r.type === LEAVE && r.memberName === day.name && r.date === day.date && (r.source ?? '') === 'manual'
            && r.changedBy === log.savedBy && markedBy(r, log.id);
        if (own && fromAbsence.has(key)) {
            // The absence the Save's leave replaced, put back at the fixed id (above). `shown` is the leave
            // row, which the checked commit requires to be there still, unchanged.
            reabsence.push({ kind: 'reabsence', date: day.date, fixedId, shown: r, replaces: [],
                fields: { memberName: day.name, date: day.date, type: ABSENCE, value: 'SICK', note: '', source: 'manual',
                    changedBy: undoneBy, replacedType: r.replacedType && r.replacedType !== ABSENCE ? r.replacedType : null, leaveYear: null } });
        } else if (own && shiftOf.has(key)) {
            // The shift the Save's leave replaced, put back at the fixed id (above), checked against the leave row.
            reshift.push({ kind: 'reshift', date: day.date, fixedId, shown: r, replaces: [],
                fields: { memberName: day.name, date: day.date, type: SHIFT, value: /** @type {string} */ (shiftOf.get(key)), note: '',
                    source: 'manual', changedBy: undoneBy, replacedType: null, leaveYear: null } });
        } else if (own) remove.push(r);
        else if (shiftOf.has(key) && r.type === SHIFT && r.value === shiftOf.get(key) && (r.source ?? '') === 'manual' && r.changedBy === undoneBy
            && savedAt > 0 && tsToMillis(r.createdAt) > savedAt && onDay.every(x => x === r || !writtenSince(x))) alreadyShift.push(key);
        else if (fromAbsence.has(key) && r.type === ABSENCE && (r.source ?? '') === 'manual' && r.changedBy === undoneBy
            && savedAt > 0 && tsToMillis(r.createdAt) > savedAt && onDay.every(x => x === r || !writtenSince(x))) alreadyAbsent.push(key);
        else kept.push(key);
    }
    return { remove, kept, gone, restore, already, reabsence, alreadyAbsent, reshift, alreadyShift };
}

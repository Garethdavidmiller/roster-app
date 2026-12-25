// @ts-check
/**
 * al-leave-log.js — the Annual Leave sheet's upload log: what earlier logs say about a new file
 * (`judgeUploads`), what a Save's own log lists (`logLists`, `landedWrites`, `logFields`), and what an Undo may
 * take back or put back (`planUndo`). Pure. The plans are al-leave-plan.js's; the writer is al-leave-save.js
 * (docs/DECISIONS.md → The annual leave uploader).
 *
 * ── EVERY RECORD A SAVE WRITES CARRIES THAT SAVE'S ID ── The log's id is minted before anything is sent and
 * every write carries it (`uploadId`; firestore.rules accepts it only on the admin's manual AL). Every other
 * writer drops it, so a record still carrying it is that Save's, unchanged. A log from before the mark (no
 * `writesMarked`) cannot tell its days from a later change: ITS UNDO IS NOT OFFERED and `planUndo` takes nothing
 * back for it (its days are removed by hand in Admin).
 *
 * ── THE LOG IS WRITTEN FROM WHAT THE SERVER SAYS, NOT FROM WHAT WAS SENT ── After a Save every compared person is
 * read again: `inLine` is every sheet leave day then held as leave, `added` only the days the read shows this Save
 * created, still marked. A part with no answer may still have landed, so nothing is assumed.
 * A DAY THE SAVE WAS REFUSED ON IS NEVER ITS OWN: its days are `exclude`d from what landed. A refused part's
 * REMOVALS are claimed only where a record of that part shows it committed (`landedWrites`).
 *
 * ── PROTECTION REACHES ACROSS THE NEW YEAR ── A sheet runs into next January, so `judgeUploads` protects with this
 * year's and last year's logs (`uploadLogYears`; which copy is newer is this year's logs' question alone). SO THE
 * LOGS KEPT ARE THE TWO YEARS THE OLDEST SAVEABLE SHEET READS (`oldestKeptLogYear`): last year's sheet can still be
 * saved, and the logs of the year before it protect its first January days. Prune any more and a day cancelled in
 * the app would come back. A sheet older than last year's is a check only (`saveRefusal`).
 *
 * ── A LOG WRITTEN LATE IS ORDERED BY WHEN ITS SAVE BEGAN ── A Save whose read-back failed is logged by the next
 * check (operations-al-save.js → `finishPendingLog`), so `savedAt` can be after a later Save's. Every comparison
 * of a log's time goes through `logBegan`, so the Undo on offer is the Save the admin made last.
 */

import { manualOverrideId } from './override-id.js';
import { isRosterImport, tsToMillis } from './override-utils.js';
import { isValidLeaveYear } from './leave-year.js';
import { TIMED_SHIFT } from './al-leave-compare.js';
import { allowanceEntry } from './al-allowance-figures.js';
import { dayKey, parseDayKey, writableDate, saveParts, oldestSaveableYear, LEAVE_TYPE as LEAVE, SHIFT_TYPE as SHIFT } from './al-leave-plan.js';

/** @typedef {import('./al-leave-plan.js').PlannedWrite} PlannedWrite */
/** @typedef {import('./al-leave-plan.js').PersonPlan} PersonPlan */
/** @typedef {import('./al-leave-plan.js').AllowanceWrite} AllowanceWrite */

/** The most days one upload log may list: firestore.rules' cap on `inLine` (the test holds the two together). */
export const LOG_MAX_DAYS = 4000;
/** The most allowances one upload log may list: firestore.rules' cap on `allowances`. */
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
  *   `removed`: the days this Save took out; `restored`: what its Undo put back;
  *   `fromAbsence`: the days of `added` it wrote over an absence, with "|<type>" where that absence had replaced
  *   something its leave does not carry (al-leave-plan.js → `absenceReplaced`);
  *   `removedReplaced`: the days of `removed` whose leave was recorded over a swapped or changed day, each
  *   "Name|YYYY-MM-DD|<the type it replaced>";
  *   `fromShift`: the days of `added` it wrote over a shift, each "Name|YYYY-MM-DD|<the shift's value>";
  *   `writesMarked`: every record of this Save carries its id (header);
  *   `allowances`: each allowance it set, "Name|YYYY|<old>|<new>". A list is absent on a log older than it
  */

/** The upload logs' years a check of `year`'s sheet reads (header). @param {number} year @returns {[number, number]} */
export const uploadLogYears = year => [year - 1, year];

/**
 * The oldest year whose upload logs a Save keeps (header); it prunes every year before (`pruneUploadLogs`).
 * @param {string} todayStr @returns {number}
 */
export const oldestKeptLogYear = todayStr => Math.min(...uploadLogYears(oldestSaveableYear(todayStr)));

/**
 * When a logged Save began, in milliseconds: the earlier of `startedAt` and `savedAt` (header), so a fast device
 * clock changes nothing. 0 when the log has no readable time.
 * @param {{ savedAt?: any, startedAt?: any }} l @returns {number}
 */
export function logBegan(l) {
    const logged = tsToMillis(l?.savedAt);
    const began = tsToMillis(l?.startedAt);
    return began > 0 && logged > 0 ? Math.min(began, logged) : logged;
}

/**
 * When a Save now begins: this device's clock, but after everything the check read of earlier Saves and after the last
 * one from this page. A slow clock would order it under them (`logBegan`): the wrong Save's Undo offered, its own days
 * unprotected. NOT `trustedNow`, the sign-in token's issue time, which is one instant for every Save made under a token.
 * @param {UploadLog[]} logs @param {number} [last] milliseconds @param {number} [now] @returns {Date}
 */
export const saveStart = (logs, last = 0, now = Date.now()) =>
    new Date(Math.max(now, last + 1, ...logs.flatMap(l => [tsToMillis(l?.savedAt) + 1, tsToMillis(l?.undoneAt) + 1])));

/**
 * What earlier logs (this year's and last year's) say about a new file:
 *   · `older`: a copy older than the newest one logged for its year is refused. The same copy again is allowed, so
 *     a Save stopped half way is finished by uploading it again.
 *   · `protectedKeys`: every day any log calls in line, less what a later undo took back (the Undo removed it, not
 *     somebody in the app) and less what a LATER Save removed, unless that Save's own Undo put it back
 *     (`restored`) — else a later sheet that has the day again could never add it back.
 *   · `undoable`: THE LATEST SAVE THAT CHANGED DAYS OR ALLOWANCES (`changedDays`), or null. A swaps-only log has
 *     nothing to take back and is passed over; none once used (the rules allow one Undo). Safe past a later Save,
 *     because Undo removes only records still carrying the mark.
 *   · `unmarked`: that Save when it predates the mark, so the card can say why there is no Undo.
 * @param {{ logs: UploadLog[], file: import('./al-leave-file.js').LeaveFile }} a
 * @returns {{ newest: UploadLog|null, undoable: UploadLog|null, unmarked: UploadLog|null, older: boolean,
 *             protectedKeys: Set<string> }}
 */
export function judgeUploads({ logs, file }) {
    const all = (logs || []).filter(l => l && typeof l.clerksLastSaved === 'string');
    /** Newest first: by the workbook copy, then by when its Save began. @param {UploadLog} a @param {UploadLog} b */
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
    // Each Save's removals that still stand.
    const removals = all.filter(l => Array.isArray(l.removed) && l.removed.length)
        .map(r => ({ at: logBegan(r), keys: new Set(/** @type {string[]} */ (r.removed)
            .filter(k => !(Array.isArray(r.restored) && r.restored.includes(k)))) }));
    /** @type {Set<string>} */ const protectedKeys = new Set();
    // Last year's logs included (header): their next-January days are this file's first ones.
    for (const l of all) {
        const savedAt = logBegan(l);
        /** @param {string} k */
        const undoneSince = k => undos.some(u => u.keys.has(k) && (u.log === l || (u.at > 0 && savedAt > 0 && u.at > savedAt)));
        /** @param {string} k */
        const removedLater = k => removals.some(r => r.keys.has(k) && r.at > 0 && savedAt > 0 && r.at > savedAt);
        for (const k of Array.isArray(l.inLine) ? l.inLine : []) if (!undoneSince(k) && !removedLater(k)) protectedKeys.add(k);
    }
    const offered = lastAdding && !('undoneAt' in lastAdding) ? lastAdding : null;
    const marked = offered?.writesMarked === true;
    return { newest, undoable: marked ? offered : null, unmarked: marked ? null : offered, older, protectedKeys };
}

/**
 * How many days a logged Save added and removed, and how many allowances it set.
 * @param {{ added?: unknown, removed?: unknown, allowances?: unknown }|null|undefined} l a log, or the lists `logLists` makes for one
 * @returns {{ added: number, removed: number, allowances: number }}
 */
export const logCounts = (l) => ({ added: Array.isArray(l?.added) ? l.added.length : 0, removed: Array.isArray(l?.removed) ? l.removed.length : 0,
    allowances: Array.isArray(l?.allowances) ? l.allowances.length : 0 });

/**
 * How many changes an Undo of this Save would reverse. A Save that only set an allowance has an Undo too.
 * @param {{ added?: unknown, removed?: unknown, allowances?: unknown }|null|undefined} l
 * @returns {number}
 */
export const changedDays = (l) => { const c = logCounts(l); return c.added + c.removed + c.allowances; };

/**
 * The upload log's lists, from what the app holds AFTER the Save: `inLine`, every sheet leave day held as leave;
 * the others what this Save did, each still its own (`UploadLog` says what each holds). Sorted, each once.
 * @param {{ after: import('./al-leave-compare.js').PersonComparison[], plans: PersonPlan[],
 *           recordsByName: Map<string, any[]>, savedBy: string, uploadId: string, exclude?: Map<string, string[]>,
 *           attempted?: Map<string, string[]>, unconfirmed?: Map<string, string[]>, allowanceRows?: any[] }} a
 *   `exclude`: each person's days the Save was refused on; `attempted`: those it sent or tried; `unconfirmed`: the
 *   days of a part a stop cut off (all `landedWrites`); `allowanceRows`: the stored allowances as read after the Save
 * @returns {{ inLine: string[], added: string[], removed: string[], fromAbsence: string[], removedReplaced: string[], fromShift: string[],
 *             allowances: string[] }}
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
    // Only of `removed`: the rules hold it to no longer than that list.
    const removedReplaced = new Set();
    for (const plan of plans) {
        for (const w of plan.writes) {
            const key = dayKey(plan.name, w.date);
            if (w.kind === 'remove' && w.replacedFrom && removed.has(key)) removedReplaced.add(`${key}|${w.replacedFrom}`);
        }
    }
    /** The landed days of one kind, each with its write: only of `added`, as the rules require. @param {PlannedWrite['kind']} kind */
    const landedOver = kind => [...landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: [kind], exclude, attempted, unconfirmed })]
        .flatMap(([name, dates]) => dates.map(date => ({ key: dayKey(name, date),
            write: plans.find(p => p.name === name)?.writes.find(w => w.kind === kind && w.date === date) })));
    // One entry a day, so the list is never longer than `added`.
    const fromAbsence = landedOver('add-over-absence').map(({ key, write }) => (write?.absenceReplaced ? `${key}|${write.absenceReplaced}` : key));
    // Always a timed value: only a timed shift is asked about.
    const fromShift = landedOver('add-over-shift').flatMap(({ key, write }) => (write?.shiftValue ? [`${key}|${write.shiftValue}`] : []));
    const allowances = landedAllowances({ plans, allowanceRows, savedBy, attempted })
        .map(name => allowanceEntry(name, /** @type {AllowanceWrite} */ (plans.find(p => p.name === name)?.allowance)));
    return { inLine: [...inLine].sort(), added: [...added].sort(), removed: [...removed].sort(), fromAbsence: fromAbsence.sort(),
        removedReplaced: [...removedReplaced].sort(), fromShift: fromShift.sort(), allowances: allowances.sort() };
}

/**
 * The people whose allowance this Save set, as a read after it shows: it was tried, and the document holds the
 * Save's figure, from this file, set by `savedBy`. A stored figure carries no mark of its Save (the rules take
 * none), so it is known by what it holds.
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

/** The kinds of write that create a record, which an Undo may take back; a 'swap' rewrites one. */
const ADDING = ['add', 'add-swapped', 'add-over-absence', 'add-over-shift'];

/**
 * The writes that a post-Save read shows landed as written, by person: what the receipt counts, since a lost-answer
 * Save may have landed whole. `kinds` narrows them; `exclude` drops the refused days.
 * A REMOVAL LANDED ONLY IF IT WAS SENT: it leaves no mark, only absent rows, which a manager's cancellation also
 * leaves, and an Undo would then restore cancelled leave. So it counts only on a day in `attempted`.
 * NOR, IN A PART REFUSED OR CUT OFF BY A STOP (`unconfirmed`), ONE THE READ CANNOT TELL WAS THE SAVE'S: a part
 * commits whole, so the evidence is a record of the SAME part (`saveParts`) still carrying the mark. Without one the
 * removal is left out: it stays removed; only the Undo loses it. A cut-off part's adds prove themselves (`landedAs`).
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
        // The part in doubt, and whether a record of it shows it committed (above).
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
 * Does `r` still carry the mark of the Save whose id is `id`? Never with no id: a record without a mark must not
 * pass for the mark of a Save that had none.
 * @param {any} r @param {unknown} id @returns {boolean}
 */
const markedBy = (r, id) => typeof id === 'string' && id !== '' && !!r && r.uploadId === id;

/**
 * The upload log's fields, all but the server's `savedAt`. Null when there is nothing to record, or more than a log
 * may hold (the rules would refuse it, and the receipt says so instead). A Save that only removed leave, or only
 * set allowances, is still recorded, or it would have no Undo.
 * @param {{ file: import('./al-leave-file.js').LeaveFile, inLine: string[], added: string[], removed?: string[], fromAbsence?: string[], removedReplaced?: string[],
 *           fromShift?: string[], allowances?: string[], savedBy: string, appVersion: string, startedAt?: Date|null }}
 *   a `startedAt`: when the Save began; left off when it is not a real date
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
 * A log's list of "Name|YYYY-MM-DD|value" entries, by day. One that does not parse, or whose value is not one, is
 * no entry. Read only by a day's own key, so an entry for a day the log does not list can put nothing back.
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

/** An override type, as a log's entry names one. */
const TYPE_ENTRY = /^[a-z_]+$/;

/** One log, read for its Undo. @param {UploadLog} log @param {string} undoneBy */
function readForUndo(log, undoneBy) {
    const absenceOver = entriesOf(log.fromAbsence, TYPE_ENTRY);
    return {
        log, undoneBy,
        savedAt: logBegan(log),
        absenceOver, fromAbsence: new Set([...(Array.isArray(log.fromAbsence) ? log.fromAbsence : []), ...absenceOver.keys()]),
        // A shift is bounded as firestore.rules bounds its value: one the rules would refuse is no entry, so its day is
        // deleted, not sent to a refusal.
        shiftOf: entriesOf(log.fromShift, TIMED_SHIFT), replacedOf: entriesOf(log.removedReplaced, TYPE_ENTRY),
        // The year each returned day was paid from, where the log keeps one per day (`leaveMoves`: one person's days
        // can span two sheets' years); otherwise the log's own `year` stands.
        yearOf: entriesOf(log.removedYears, /^\d{4}$/),
    };
}
/** @typedef {ReturnType<typeof readForUndo>} Undoing */
/** @typedef {{ key: string, name: string, date: string, fixedId: string, onDay: any[] }} UndoDay  a day the log lists, with its records now */

/** Stamped after the Save, or with no stamp to tell. @param {Undoing} undoing @param {{ createdAt?: unknown }|null|undefined} r */
const writtenSince = ({ savedAt }, r) => { const at = tsToMillis(r?.createdAt); return !(at > 0) || !(savedAt > 0) || at > savedAt; };

/** @param {{ source?: string }} r */
const isManual = r => (r.source ?? '') === 'manual';

/** One day put back, at its fixed id, as Admin's own cards write it. @param {'add'|'reabsence'|'reshift'} kind @param {UndoDay} day @param {PlannedWrite['shown']} shown
 *  @param {string} undoneBy @param {{ type: string, value: string, replacedType: string|null, leaveYear: number|null }} what @returns {PlannedWrite} */
function putBack(kind, { name, date, fixedId }, shown, undoneBy, { type, value, replacedType, leaveYear }) {
    return { kind, date, fixedId, shown, replaces: [],
        fields: { memberName: name, date, type, value, note: '', source: 'manual', changedBy: undoneBy, replacedType, leaveYear } };
}

/** A day the Save REMOVED: put back, already back, or kept as it is now. @param {Undoing} undoing @param {UndoDay} day
 *  @returns {[string, any]} which list, and what joins it */
function undoRemoved(undoing, day) {
    const { log, undoneBy, replacedOf, yearOf } = undoing, { key, date, fixedId, onDay } = day;
    // This Undo's own restore, from a press cut short: plain manual leave carrying the log's mark.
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
    const { log, undoneBy, savedAt, fromAbsence, absenceOver, shiftOf } = undoing, { key, name, date, fixedId, onDay } = day;
    const r = onDay.find(x => x?.id === fixedId), shift = shiftOf.get(key);
    // What a roster upload wrote still stands under the leave: a hand-made copy over it would be asked about at the next
    // upload, so taking the leave back is the whole of it.
    const standsUnder = (/** @type {(x: any) => boolean} */ same) => onDay.some(x => isRosterImport(x) && same(x));
    if (!r) return ['gone', key];
    if (r.type === LEAVE && r.memberName === name && r.date === date && isManual(r) && r.changedBy === log.savedBy && markedBy(r, log.id)) {
        // `shown` is the leave row, which the checked commit requires to be there still, unchanged.
        if (fromAbsence.has(key)) {
            const replacedType = absenceOver.get(key) ?? (r.replacedType && r.replacedType !== ABSENCE ? r.replacedType : null);
            if (standsUnder(x => x.type === ABSENCE && (x.replacedType ?? null) === replacedType)) return ['uncover', { row: r, as: 'absence' }];
            return ['reabsence', putBack('reabsence', day, r, undoneBy, { type: ABSENCE, value: 'SICK', replacedType, leaveYear: null })];
        }
        if (shift !== undefined && standsUnder(x => x.type === SHIFT && x.value === shift)) return ['uncover', { row: r, as: 'shift' }];
        if (shift !== undefined) return ['reshift', putBack('reshift', day, r, undoneBy, { type: SHIFT, value: shift, replacedType: null, leaveYear: null })];
        return ['remove', r];
    }
    // An earlier press's own rewrite, which carries no mark, so it is known by its shape.
    const rewritten = isManual(r) && r.changedBy === undoneBy && savedAt > 0 && tsToMillis(r.createdAt) > savedAt
        && onDay.every(x => x === r || !writtenSince(undoing, x));
    if (rewritten && shift !== undefined && r.type === SHIFT && r.value === shift) return ['alreadyShift', key];
    if (rewritten && fromAbsence.has(key) && r.type === ABSENCE) return ['alreadyAbsent', key];
    return ['kept', key];
}

/**
 * What an Undo of `log` may take back: each day the Save ADDED whose record is still its own (fixed id, AL, by the
 * log's author, carrying the log's id). Rewritten since → `kept`; gone → `gone`. A pre-mark log's days carry no id, so
 * every one is `kept`; it lists none removed (removals came after the mark).
 * A 'swap' is never undone: the rules stamp every write afresh, so a "restored" record would be a new one claiming
 * to be the old.
 * AND IT PUTS BACK WHAT THE SAVE REMOVED (owner decision), each day nobody has written since, as Admin's leave card
 * writes it. A removed next-January day charged to the sheet's year comes back charged there. Lost: author, time
 * and note.
 * LEAVE OVER A SWAPPED OR CHANGED DAY COMES BACK WITH WHAT IT REPLACED (`removedReplaced`), so it still costs a day.
 * An unparseable entry, or one naming a day not in `removed`, is IGNORED.
 * "WRITTEN SINCE" MEANS SINCE THE SAVE: an older record surfacing once the leave goes (a roster-upload shift) does
 * not block the restore; one stamped after the Save, or unreadably stamped, does.
 * A RESTORE CARRIES THE LOG'S OWN MARK, so an Undo cut short is finished by pressing again: a day already back as
 * marked plain leave with nothing since is `already`.
 * LEAVE WRITTEN OVER AN ABSENCE GOES BACK TO THE ABSENCE (owner decision): a `fromAbsence` day still the Save's own
 * is REWRITTEN at its fixed id as Admin's absence card writes one — by whoever undoes it, NO mark (the rules take
 * `uploadId` on AL alone), with the type the absence itself had replaced: the entry's own, else the leave's, so a swapped
 * shift underneath survives. (A v31.04 log has no entry's own, so there an absence over a rest day comes back as over a
 * shift.) With no mark, a repeat press knows its own rewrite by SHAPE (`alreadyAbsent`); somebody else's absence there is
 * kept.
 * LEAVE WRITTEN OVER A SHIFT GOES BACK TO THE SHIFT (owner decision), the same way, from `fromShift`, with no
 * `replacedType` (`alreadyShift` on a repeat press). An entry that is not a timed shift is as none (the day is deleted).
 * WHAT A ROSTER UPLOAD WROTE STILL STANDS UNDER THE LEAVE, so taking the leave back is what shows its shift or absence
 * again (`uncover`); one from a Save before v31.05, which deleted the upload's record, comes back as a manual one.
 * @param {{ log: UploadLog, recordsByName: Map<string, any[]>, undoneBy?: string }} a
 * @returns {{ remove: any[], uncover: Array<{ row: any, as: 'absence'|'shift' }>, kept: string[], gone: string[], restore: PlannedWrite[], already: string[],
 *             reabsence: PlannedWrite[], alreadyAbsent: string[], reshift: PlannedWrite[], alreadyShift: string[] }}
 *   `remove` and `uncover`: the rows to delete, as read (an uncovered day shows what the upload wrote, `as`); `restore`: the removed days to write back; `reabsence` and `reshift`: the
 *   added days to rewrite as what they replaced; each `already…`: those an earlier press of this Undo did
 */
export function planUndo({ log, recordsByName, undoneBy = '' }) {
    /** @type {ReturnType<typeof planUndo>} */
    const plan = { remove: [], uncover: [], kept: [], gone: [], restore: [], already: [], reabsence: [], alreadyAbsent: [], reshift: [], alreadyShift: [] };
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

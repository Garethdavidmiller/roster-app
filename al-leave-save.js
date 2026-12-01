// @ts-check
/**
 * al-leave-save.js — the Annual Leave sheet's Save, its upload log and its Undo, against Firestore.
 * Phase 2b of the annual leave uploader (docs/DECISIONS.md → The annual leave uploader). WHAT is written is
 * decided by al-leave-plan.js, and what is logged and undone by al-leave-log.js; this module sends it, checked, and reads back what landed. The card
 * (operations-al-save.js) wires it.
 *
 * ── EVERY PART IS CHECKED, ADDITIONS INCLUDED ───────────────────────────────────────────────────
 *
 * The roster import adds in plain batches, because its records take random ids and lose to manual
 * ones (roster-import-save.js). The uploader writes MANUAL records at fixed ids, as the Admin leave
 * card does, so a plain add would silently replace whatever a manager saved there after the check
 * read the day. So every part commits through `commitChecked` (admin-override-store.js): one
 * transaction that refuses, writing nothing and naming the days, unless each day still holds what the
 * check read and each fixed id holds nothing the check did not see. It waits for this device's own
 * unsent saves first, and recognises its own write after an answer was lost — on a RE-RUN only
 * (`lostAnswerOnly`), and only by the Save's own id on the record: on a first attempt nothing of the
 * Save's can be there yet, and on any attempt a record exactly like it without that id is the admin's
 * own booking of the day, made by hand after the check, refused like any other change (reviews,
 * 15 Nov 2026). The store is loaded with a check that can be saved, never
 * with the page (`preloadSaveStore`): a page load only reads, and Operations loads none of Admin's
 * store until a Save is on offer (e2e/operations.spec.js). Loading it then, from the release the page
 * came from, means an update arriving later cannot hand the Save a newer store than its page; when it
 * cannot load at all, the Save says it never started (`STORE_UNLOADED`), because nothing was sent.
 *
 * OPERATIONS HAS NO ADMIN CACHE. `commitChecked` looks an id up in Admin's page cache, which this page
 * never fills, so here an id passed without its row means "must hold nothing at all". Every record a
 * part overwrites or replaces is therefore passed as the ROW the check read (the plan's `shown` and
 * `replaces`), and only the fixed id of a day that held nothing goes as an id alone.
 *
 * ── OFFLINE, NOTHING IS HELD ────────────────────────────────────────────────────────────────────
 *
 * `holdOffline: false`. A check needs the server, and a batch held on the device could not be
 * checked when it landed, hours later, over whatever the day held by then. A device that knows it is
 * offline writes nothing at all; a part that cannot reach the server writes nothing and stops the
 * Save; one whose ANSWER was lost may have landed (`partial`), which the read after the Save settles.
 *
 * ── ONE PERSON AT A TIME, IN PARTS UNDER FIRESTORE'S LIMIT ──────────────────────────────────────
 *
 * Each person's writes are cut into parts of at most 450 operations (`saveParts`, al-leave-plan.js); a year of one
 * person's leave is one part. A part refused because a day changed stops THAT person, whose later
 * parts were planned from a check that is now wrong about them, and the others go on. Losing the
 * server, or the account, stops everybody.
 *
 * ── THE LOG IS WRITTEN LAST, ONCE ───────────────────────────────────────────────────────────────
 *
 * After the Save the card reads every compared person again (`readMemberRecords`), builds the log
 * from that read (`logLists`, `logFields`) and writes it here, in a transaction that reads first. A
 * create whose answer is lost is sent again, and the copy arrives as an UPDATE, which the rules refuse
 * (firestore.rules → alUploads). So the id is minted once per Save (`newUploadLogId`), before its first
 * write, which carries it — as every record of the Save does — and a run that finds the log already
 * there writes nothing. Logs older than last year are then deleted
 * (`pruneUploadLogs`): a log is only needed while its year's sheet can still be saved, which is this
 * year's and last year's (al-leave-plan.js → `saveRefusal`). The deleting is housekeeping, and the
 * Save does not wait for it: a batch with no answer waits for the connection, and held the card on
 * "Saving…" (review). Each attempt builds its own batch, because a batch commits once.
 *
 * The logs read for a check are this year's AND last year's (`readUploadLogs`): last year's sheet ran
 * into this January, so its log protects this file's first days too.
 *
 * ── UNDO TAKES BACK ONLY WHAT IS STILL THE SAVE'S OWN ───────────────────────────────────────────
 *
 * `planUndo` keeps any day changed since the Save: any rewrite of a day, by anybody, takes the Save's
 * id off its record (al-leave-log.js → header). A colleague's change landing between that read and
 * the delete is refused by the check, and the refused days are kept while the rest of the person's
 * days still go — because the log can be marked undone only ONCE, so a refusal that kept a whole
 * person would leave their days with no Undo at all.
 *
 * AN UNDO FROM A PAGE THAT IS OUT OF DATE WRITES NOTHING. The Undo plans from the log read at
 * the check, which may be hours old: another tab, or another admin, may have undone the Save since. The mark
 * is made last, so the first cut found out only after every write — having put leave back, or written an
 * absence over leave booked since the first Undo. So the log is read again from the server before anything
 * is sent (`readUndoneAt`), and one already undone writes nothing and says so (`logged: 'already'`, with
 * nothing in any list). A read that cannot be made sends nothing either (`LOG_UNREAD`).
 *
 * AN UNDO CUT SHORT IS FINISHED BY PRESSING IT AGAIN (review, 15 Nov 2026). Its deletes can land and
 * its mark not, or the connection can go between two people. Marking only what that press removed left
 * a button that removed nothing and marked nothing, for good, and the first press's days "removed in
 * the app since" for ever. So the mark is made whenever an Undo runs to its end having anything to
 * mark, and it takes back every day of the Save's that is now gone, whoever removed it: the Undo
 * withdraws the Save, and its claim on a day goes with it. A day kept because somebody changed it stays
 * the changer's; an Undo that finds every day changed marks nothing, as before.
 *
 * The same holds for the days a Save REMOVED. Each day the Undo puts back is written with the log's own
 * mark (`uploadId`), so the next press knows it for this Undo's, not a change since: it is counted as
 * put back (`planUndo` → `already`), and the log is marked with it. Unmarked, the restored day read as
 * changed since, so an Undo of a Save that only removed found nothing to do, marked nothing, and said
 * nothing had been put back — for good. A day the log lists in `removedReplaced` comes back carrying the
 * `replacedType` its leave had (al-leave-log.js → `planUndo`), so a day put back over a swap still costs a day.
 *
 * LEAVE A SAVE WROTE OVER AN ABSENCE (the log's `fromAbsence`, owner 29 Nov 2026) is not deleted but
 * rewritten as the absence, at its fixed id, checked to find the Save's leave row still there — a change
 * since refuses it and keeps the day, as a delete's would. It counts in `undone`: the Save no longer has
 * it. An absence carries no mark (the rules take one on leave alone), so a later press knows its own
 * rewrite by shape (al-leave-log.js → `planUndo`). LEAVE IT WROTE OVER A SHIFT (`fromShift`) is rewritten
 * as that shift the same way (`reshifted`), with no mark — one the roster upload wrote comes back manual.
 *
 * ── AN ALLOWANCE IS SET CHECKED TOO, AFTER ITS PERSON'S DAYS (owner, 30 Nov 2026) ───────────────
 *
 * A confirmed person's allowance (al-leave-plan.js → `allowance`) is written to `alAllowances` once their
 * days have gone, in a transaction of its own that reads the document first and REFUSES, writing nothing,
 * unless it still holds what the check read — the same figure, or nothing (`setAllowanceChecked`). A person
 * whose days were refused is not set: the check was wrong about them. A re-run that finds the Save's own
 * figure there (an answer lost) is done, never refused; a first attempt that finds it is somebody else's.
 * The Undo puts each figure back the same way (`undoAllowanceStep`): only where the document still holds the
 * Save's own figure; one set since is kept, and named.
 *
 * ── A REMOVAL OF LEAVE ALREADY GONE IS NOT THE SAVE'S ───────────────────────────────────────────
 *
 * A row the server no longer holds is "no difference" to the checked commit: right for a re-run that
 * meets this Save's own delete, wrong for a first attempt, where a row gone means somebody else deleted
 * it after the check — leave cancelled in Admin. Logged as this Save's removal, its Undo would bring the
 * cancelled leave back. So the rows a removal deletes must still be there on the FIRST attempt
 * (`mustExistFirst`, admin-override-store.js); gone, the part is refused by date like any change, its
 * person stops, and the day stays out of the log (`exclude`). A re-run still takes gone as gone.
 * The refusal names only the days that changed, so the part's OTHER removals are kept out of the log too
 * unless the read after the Save finds a record of that part with this Save's id — proof the part
 * committed after all (al-leave-log.js → `landedWrites`; review, 30 Nov 2026): otherwise leave a manager
 * cancels between the refusal and that read would be logged as this Save's removal.
 *
 * ── NOTHING HERE QUOTES A NAME INTO A LOG ───────────────────────────────────────────────────────
 *
 * Names and dates go back to the card, which draws them; nothing is passed to `console` except an
 * error's code. Not for the Error Log's sake — it keeps only uncaught errors and slow saves, never a
 * console line — but because the device may be shared: the console holds every line for as long as
 * the page is open, and whoever opens the browser's developer tools on that PC next can read them.
 */

import { db, collection, query, where, getDocs, doc, runTransaction, writeBatch, serverTimestamp, writeWithClaimRetry,
    COLLECTIONS } from './firebase-client.js';
import { buildOverrideWrite, chunkByWrites } from './override-utils.js';
import { overrideFromSnapshot } from './override-compare.js';
import { saveParts, dayKey } from './al-leave-plan.js';
import { planUndo } from './al-leave-log.js';
import { allowanceDocId, parseAllowanceEntry, undoAllowanceStep } from './al-allowance-figures.js';
import { withSlowSaveNotice } from './slow-save.js';
import { SIGNED_OUT_CODE, UNCONFIRMED_CODE } from './claim-retry.js';

/** How many members' records are read at once: enough to be quick, few enough to be gentle. */
const READ_CONCURRENCY = 6;
/** How a transaction ends when it never reached the server. */
const NO_SERVER = new Set(['unavailable', 'deadline-exceeded']);
/** The code a read answered from this device's cache throws with: no read at all (header). */
export const CACHED_READ = 'offline';
/** What a refused part says; the card names the person and the days itself. */
const REFUSED_LINE = 'A day changed after the check, so nothing was written for this person.';

/** @param {{ metadata?: { fromCache?: boolean } }|null|undefined} snap  a Firestore snapshot @returns {void} */
function refuseCached(snap) {
    if (snap?.metadata?.fromCache) throw Object.assign(new Error('read served from the offline cache'), { code: CACHED_READ });
}

/**
 * Every listed member's records, read whole (`where('memberName', '==', …)`), a few at a time. A read
 * answered from this device's cache is no read: it can be partial or empty, so it stops the lot. A
 * record this device saved but has not sent is read as its own copy (`overrideFromSnapshot`).
 * Throws `{ code }` on the first failure, and never with a name in it.
 * @param {string[]} names @returns {Promise<Map<string, any[]>>}
 */
export async function readMemberRecords(names) {
    /** @type {Map<string, any[]>} */ const out = new Map();
    let next = 0;
    async function worker() {
        while (next < names.length) {
            const name = names[next++];
            const snap = await getDocs(query(collection(db, COLLECTIONS.overrides), where('memberName', '==', name)));
            refuseCached(snap);
            /** @type {any[]} */ const rows = [];
            snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => rows.push(overrideFromSnapshot(d)));
            out.set(name, rows);
        }
    }
    await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, names.length) }, worker));
    return out;
}

/**
 * Every upload log for a year AND the year before (header: last year's sheet runs into this January),
 * ids included — refused when answered from the cache, like a record read: a log this device has not
 * seen would let an older copy through.
 * @param {number} year @returns {Promise<Array<import('./al-leave-log.js').UploadLog & { id: string }>>}
 */
export async function readUploadLogs(year) {
    const snap = await getDocs(query(collection(db, COLLECTIONS.alUploads), where('year', 'in', [year - 1, year])));
    refuseCached(snap);
    /** @type {any[]} */ const logs = [];
    snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => logs.push({ ...d.data(), id: d.id }));
    return logs;
}

/**
 * @typedef {{ saved: Map<string, string[]>, refused: Map<string, string[]>, attempted: Map<string, string[]>,
 *             unconfirmed: Map<string, string[]>, stopped: null|'offline'|'unconfirmed'|'failed'|'not-started', code: string|null, partial: boolean,
 *             allowancesSet: string[], allowancesRefused: string[] }} SaveOutcome
 *   `unconfirmed`: the dates of the part a stop cut off, whose answer never came (al-leave-log.js → `landedWrites`);
 *   `allowancesSet`: the people whose allowance was set; `allowancesRefused`: those whose figure had changed after
 *   the check, so was not (header). A person whose allowance was tried is in `attempted`, with no dates of its own;
 *   `attempted`: each person's dates of every part handed to the checked commit — sent, or tried and refused
 *   or cut off. A part never reached (after its person was refused, or the Save stopped) is not in it, and
 *   only a removal in it may count as landed (al-leave-log.js → `landedWrites`);
 *   `saved`: each person's dates whose part committed; `refused`: each person's dates a colleague
 *   changed after the check (nothing of that part was written, nor of their later parts); `stopped`:
 *   why the Save ended early, with the error's `code` — 'not-started' when the store could not load,
 *   or the Save had no id to mark its records with, and nothing was sent; `partial`: a part may have landed without saying so, so only the read after
 *   the Save can say what is there
 */

/** What an Undo or a Save throws, or stops with, when Admin's checked commit could not be loaded. */
export const STORE_UNLOADED = 'leave-sheet/store-unloaded';
/** What an Undo throws when the log could not be read again before it sent anything (header). */
export const LOG_UNREAD = 'leave-sheet/log-unread';
/** What a Save stops with, before sending anything, when it was given no id to mark its records with. */
const NO_UPLOAD_ID = 'leave-sheet/no-upload-id';
/** What a refused allowance throws inside its transaction: the figure changed after the check (header). */
const ALLOWANCE_REFUSED = 'leave-sheet/allowance-changed';

/**
 * Set one person's allowance, checked (header): in one transaction, refused — writing nothing, throwing
 * `ALLOWANCE_REFUSED` — unless the document still holds `old` (null: nothing). On a re-run, a document
 * already holding exactly this figure, from this file, by this admin, is this write landed with its answer
 * lost: nothing more is written.
 * @param {string} name @param {import('./al-leave-plan.js').AllowanceWrite} a
 * @returns {Promise<void>}
 */
async function setAllowanceChecked(name, a) {
    const ref = doc(db, COLLECTIONS.alAllowances, allowanceDocId(a.year, name));
    let attempt = 0;
    await runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
        attempt++;
        const snap = await tx.get(ref);
        const now = snap.exists() ? (snap.data() ?? {}) : null;
        if (attempt > 1 && now && now.allowance === a.next && now.fileDigest === a.fileDigest && now.setBy === a.setBy) return;
        if (a.old === null ? now !== null : now?.allowance !== a.old) {
            throw Object.assign(new Error('the allowance changed after the check'), { code: ALLOWANCE_REFUSED });
        }
        tx.set(ref, { memberName: name, year: a.year, allowance: a.next, source: 'leave_sheet', fileDigest: a.fileDigest,
            setAt: serverTimestamp(), setBy: a.setBy });
    });
}

/** Admin's checked commit, loaded with a check that can be saved, not with the page (header). */
const adminStore = () => import('./admin-override-store.js').catch((/** @type {unknown} */ err) => {
    throw Object.assign(new Error('the checked commit could not be loaded'), { code: STORE_UNLOADED, cause: err });
});

/** Load the checked commit now, ahead of a Save (header). Never throws. @returns {Promise<boolean>} */
export const preloadSaveStore = () => adminStore().then(() => true, () => false);

/**
 * How a part's failure ends the Save, or null for a refusal, which ends only its person's part.
 * @param {any} err @param {string} refused the store's refusal code (`DELETE_REFUSED`)
 * @returns {{ stopped: 'offline'|'unconfirmed'|'failed', partial: boolean }|null}
 */
function stopFor(err, refused) {
    const code = err?.code;
    if (code === refused) return null;
    // A transaction that never reached the server may still have committed — unless it never started,
    // because this device's own unsent saves had not drained in time (`unsent`, commitIfUnchanged).
    if (NO_SERVER.has(code)) return { stopped: 'offline', partial: !err?.unsent };
    // The account went mid-write: it may still send once they sign back in (claim-retry.js). An
    // earlier write's unknown outcome refused this one before it started.
    if (code === SIGNED_OUT_CODE) return { stopped: 'unconfirmed', partial: true };
    if (code === UNCONFIRMED_CODE) return { stopped: 'unconfirmed', partial: false };
    return { stopped: 'failed', partial: false };
}

/**
 * Send the planned writes, person by person, part by part, each part checked (header). Every record
 * written carries `uploadId`, the id of the log this Save will write (al-leave-log.js → header): it
 * is how the Save's records are told from everybody else's, by its read-back and by its Undo.
 * @param {import('./al-leave-plan.js').PersonPlan[]} plans
 * @param {{ uploadId: string, onProgress?: (done: number, total: number) => void }} opts
 * @returns {Promise<SaveOutcome>}
 */
export async function saveLeavePlans(plans, { uploadId, onProgress } = /** @type {{ uploadId: string }} */ ({})) {
    /** @type {SaveOutcome} */
    const out = { saved: new Map(), refused: new Map(), attempted: new Map(), unconfirmed: new Map(), stopped: null, code: null, partial: false,
        allowancesSet: [], allowancesRefused: [] };
    // Never a record without the mark: nothing could tell it from the admin's own booking afterwards, so
    // the read-back would call it not saved, and no Undo could take it back (al-leave-log.js → header).
    if (typeof uploadId !== 'string' || !uploadId) return { ...out, stopped: 'not-started', code: NO_UPLOAD_ID };
    if (globalThis.navigator?.onLine === false) return { ...out, stopped: 'offline', code: 'unavailable' };
    /** @type {Awaited<ReturnType<typeof adminStore>>} */ let store;
    try { store = await adminStore(); } catch { return { ...out, stopped: 'not-started', code: STORE_UNLOADED }; }
    const { commitChecked, DELETE_REFUSED } = store;
    const writing = plans.filter(p => p.writes.length || p.allowance);
    const total = writing.reduce((n, p) => n + p.writes.length, 0);
    let done = 0;
    for (const plan of writing) {
        let personRefused = false;
        for (const part of saveParts(plan.writes)) {
            const shownByDate = new Map(part.map(w => [w.date, w.shown]));
            const removed = part.flatMap(w => w.replaces);
            // The rows a removal deletes, which must still be there when the check first reads (header) —
            // not the copies an add replaces, which may go by any hand: the add lands over the day either way.
            const mustExistFirst = part.filter(w => w.kind === 'remove').flatMap(w => w.replaces.map(r => r.id));
            /** The part's writes, onto the recorder and then the transaction — which may run again. @param {Pick<import('firebase/firestore').WriteBatch, 'set'|'delete'>} w */
            const fill = (w) => {
                for (const pw of part) {
                    for (const r of pw.replaces) w.delete(doc(db, COLLECTIONS.overrides, r.id));
                    // A removal writes no record: its deletes are the whole of it (al-leave-plan.js).
                    if (pw.fields) w.set(doc(db, COLLECTIONS.overrides, pw.fixedId), buildOverrideWrite(pw.fields, serverTimestamp(), { uploadId }));
                }
            };
            // Tried from here on, whatever it ends with (`attempted`, above).
            out.attempted.set(plan.name, [...(out.attempted.get(plan.name) ?? []), ...part.map(w => w.date)]);
            try {
                await withSlowSaveNotice(writeWithClaimRetry(() => commitChecked(fill, {
                    shownFor: (/** @type {string} */ _name, /** @type {string} */ date) => shownByDate.get(date) ?? null,
                    removed, line: REFUSED_LINE, holdOffline: false, lostAnswerOnly: true, mustExistFirst })), { batched: true, held: false });
            } catch (err) {
                const e = /** @type {{ code?: string, name?: string, dates?: string[] }|null|undefined} */ (err);
                const stop = stopFor(e, DELETE_REFUSED);
                if (!stop) {
                    out.refused.set(plan.name, Array.isArray(e?.dates) && e.dates.length ? e.dates : part.map(w => w.date));
                    personRefused = true;
                    break;   // this person stops; the others go on (header)
                }
                console.error('[AL sheet] a part of the Save failed:', e?.code ?? e?.name ?? 'unknown');
                // The part that stopped may or may not have committed, and the read cannot tell a removal of it
                // from a manager's cancellation: it is in doubt, like a refused part (al-leave-log.js → `landedWrites`).
                out.unconfirmed.set(plan.name, part.map(w => w.date));
                return { ...out, stopped: stop.stopped, code: typeof e?.code === 'string' ? e.code : null, partial: stop.partial };
            }
            out.saved.set(plan.name, [...(out.saved.get(plan.name) ?? []), ...part.map(w => w.date)]);
            done += part.length;
            onProgress?.(done, total);
        }
        // The allowance, once the person's days have gone — never for a person refused (header).
        if (!plan.allowance || personRefused) continue;
        out.attempted.set(plan.name, out.attempted.get(plan.name) ?? []);
        try {
            await withSlowSaveNotice(writeWithClaimRetry(() => setAllowanceChecked(plan.name, /** @type {import('./al-leave-plan.js').AllowanceWrite} */ (plan.allowance))), { batched: true, held: false });
            out.allowancesSet.push(plan.name);
        } catch (err) {
            const e = /** @type {{ code?: string, name?: string, dates?: string[] }|null|undefined} */ (err);
            if (e?.code === ALLOWANCE_REFUSED) { out.allowancesRefused.push(plan.name); continue; }
            const stop = stopFor(e, DELETE_REFUSED) ?? { stopped: 'failed', partial: false };
            console.error('[AL sheet] an allowance of the Save failed:', e?.code ?? e?.name ?? 'unknown');
            return { ...out, stopped: stop.stopped, code: typeof e?.code === 'string' ? e.code : null, partial: stop.partial };
        }
    }
    return out;
}

/** A new upload log's id, minted once per Save, before anything is sent: every record the Save writes
 *  carries it, and every attempt to write the log lands on the same document (header). @returns {string} */
export function newUploadLogId() {
    return doc(collection(db, COLLECTIONS.alUploads)).id;
}

/**
 * Write the upload log, once: read first, and write only if it is not there.
 * @param {string} id @param {Omit<import('./al-leave-log.js').UploadLog, 'savedAt'>} fields
 * @returns {Promise<'written'|'already'>}
 */
export async function writeUploadLog(id, fields) {
    const ref = doc(db, COLLECTIONS.alUploads, id);
    return writeWithClaimRetry(() => runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
        if ((await tx.get(ref)).exists()) return 'already';
        tx.set(ref, { ...fields, savedAt: serverTimestamp() });
        return 'written';
    }));
}

/**
 * Delete every upload log of a year before `keepFrom` (header). Housekeeping: a failure says so in the
 * console by its code and is tried again on the next Save, and a read from the cache deletes nothing.
 * @param {number} keepFrom @returns {Promise<number>} how many were deleted
 */
export async function pruneUploadLogs(keepFrom) {
    try {
        const snap = await getDocs(query(collection(db, COLLECTIONS.alUploads), where('year', '<', keepFrom)));
        if (snap?.metadata?.fromCache) return 0;
        /** @type {string[]} */ const ids = [];
        snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => ids.push(d.id));
        for (let i = 0; i < ids.length; i += 450) {
            const these = ids.slice(i, i + 450);
            // A batch commits once, even a commit that failed: each attempt builds its own (header).
            await writeWithClaimRetry(() => {
                const batch = writeBatch(db);
                for (const id of these) batch.delete(doc(db, COLLECTIONS.alUploads, id));
                return batch.commit();
            });
        }
        return ids.length;
    } catch (err) {
        console.error('[AL sheet] old upload logs were not deleted:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? 'unknown');
        return 0;
    }
}

/**
 * An Undo's sender: items go person by person, in checked parts (`commitChecked`). A part refused because a day
 * changed keeps that day — its key goes to `kept` — and sends the rest again; a refusal naming no day of the part
 * keeps it all. Deletes and writes differ only in what a part does (`fill`) and what it checks (`check`).
 * @param {string[]} kept the Undo's kept keys, added to
 * @param {{ commitChecked: Function, DELETE_REFUSED: string }} store Admin's checked commit, loaded when the Undo starts (`adminStore`)
 * @returns {(items: any[], how: { nameOf: (it: any) => string, fill: (w: any, these: any[]) => void,
 *   check: (these: any[]) => { shownFor: (name: string, date: string) => any, removed: any[] } }) => Promise<string[]>}
 *   the keys sent
 */
function partsSender(kept, { commitChecked, DELETE_REFUSED }) {
    return async (items, { nameOf, fill, check }) => {
        /** @type {string[]} */ const done = [];
        /** @type {Map<string, any[]>} */ const byName = new Map();
        for (const it of items) byName.set(nameOf(it), [...(byName.get(nameOf(it)) ?? []), it]);
        for (const [name, list] of byName) {
            for (let part of chunkByWrites(list, () => 1)) {
                while (part.length) {
                    try {
                        const these = part;
                        await withSlowSaveNotice(writeWithClaimRetry(() => commitChecked((/** @type {Pick<import('firebase/firestore').WriteBatch, 'set'|'delete'>} */ w) => fill(w, these),
                            { ...check(these), line: REFUSED_LINE, holdOffline: false })), { batched: true, held: false });
                        done.push(...these.map(it => dayKey(name, it.date)));
                        break;
                    } catch (err) {
                        const e = /** @type {{ code?: string, name?: string, dates?: string[] }|null|undefined} */ (err);
                        if (e?.code !== DELETE_REFUSED) throw err;
                        const changed = new Set(Array.isArray(e.dates) ? e.dates : []);
                        const rest = part.filter(it => !changed.has(it.date));
                        // Keep what changed; send the rest again. A refusal that names no day of this part keeps it all.
                        const keep = rest.length < part.length ? part.filter(it => changed.has(it.date)) : part;
                        kept.push(...keep.map(it => dayKey(name, it.date)));
                        part = rest.length < part.length ? rest : [];
                    }
                }
            }
        }
        return done;
    };
}

/**
 * Undo one Save (header; al-leave-log.js header): delete each day it ADDED that is still its own, and put
 * back each day it REMOVED that nobody has written since — person by person, each part checked, a refused
 * day kept and the rest sent again — then mark the log, once: taken back, every day of the Save's now gone,
 * this press's and any earlier one's; restored, every removed day now back, this press's and any earlier
 * one's. A failure other than a refusal stops it before the mark, so pressing it again finishes it: a day
 * an earlier press put back carries the log's mark, and counts as put back (header). An added day the Save
 * wrote over an absence (`fromAbsence`) is rewritten as that absence instead of deleted (`reabsent`), and
 * counts in `undone` as taken back; so is one written over a shift (`fromShift`), rewritten as that shift (`reshifted`).
 * Each allowance the Save set (`allowances`) is put back after the days, checked (header, `undoAllowanceStep`):
 * `allowancesBack` names those put back now or by an earlier press, `allowancesKept` those set since by somebody.
 * The log has no field for them (the rules let an Undo write only its four), so a press after one cut short
 * knows its own by what the document holds.
 * @param {import('./al-leave-log.js').UploadLog & { id: string }} log
 * @param {{ recordsByName: Map<string, any[]>, undoneBy: string }} a
 * @returns {Promise<{ removed: string[], kept: string[], gone: string[], restored: string[], reabsent: string[], reshifted: string[],
 *                     allowancesBack: Array<{ name: string, year: number, old: number|null }>, allowancesKept: Array<{ name: string, year: number }>,
 *                     logged: 'written'|'already'|'missing'|'nothing' }>}
 */
export async function undoUpload(log, { recordsByName, undoneBy }) {
    const plan = planUndo({ log, recordsByName, undoneBy });
    const { commitChecked, DELETE_REFUSED } = await adminStore();
    // The log as the server holds it NOW, before anything is sent (header): undone since the check, it writes nothing.
    /** @type {import('firebase/firestore').DocumentData|null} */ let now;
    try {
        now = await runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
            const snap = await tx.get(doc(db, COLLECTIONS.alUploads, log.id));
            return snap.exists() ? (snap.data() ?? {}) : null;
        });
    } catch (err) {
        throw Object.assign(new Error('the upload log could not be read again'), { code: LOG_UNREAD, cause: err });
    }
    if (now && 'undoneAt' in now) return { removed: [], kept: [], gone: [], restored: [], reabsent: [], reshifted: [], allowancesBack: [], allowancesKept: [], logged: 'already' };
    /** @type {string[]} */ const removed = [];
    /** @type {string[]} */ const kept = [...plan.kept];
    const sendParts = partsSender(kept, { commitChecked, DELETE_REFUSED });
    removed.push(...await sendParts(plan.remove, {
        nameOf: r => r.memberName,
        fill: (w, these) => { for (const r of these) w.delete(doc(db, COLLECTIONS.overrides, r.id)); },
        check: these => ({ shownFor: () => null, removed: these }),
    }));
    // The days the Save removed, put back where nothing has been written since (al-leave-log.js →
    // `planUndo`): a write to a day that held nothing is checked to find nothing still, like a Save's add.
    // Each carries the log's mark, so a press after one cut short knows it for its own (header); the days
    // an earlier press already put back are counted with this press's.
    /** @type {string[]} */ const restored = [...plan.already];
    /**
     * Write each planned day at its fixed id, person by person, each part checked: a day that held nothing
     * must hold nothing still, and one whose row was read (`shown`) must hold that row unchanged. A refused
     * day is kept and the rest sent again, as for the deletes above. The keys written are returned.
     * @param {import('./al-leave-plan.js').PlannedWrite[]} writes @param {string|null} mark the `uploadId`, or none
     * @returns {Promise<string[]>}
     */
    const sendWrites = (writes, mark) => sendParts(writes, {
        nameOf: w => /** @type {NonNullable<import('./al-leave-plan.js').PlannedWrite['fields']>} */ (w.fields).memberName,
        fill: (w, these) => { for (const pw of these) w.set(doc(db, COLLECTIONS.overrides, pw.fixedId), buildOverrideWrite(/** @type {NonNullable<import('./al-leave-plan.js').PlannedWrite['fields']>} */ (pw.fields), serverTimestamp(), { uploadId: mark })); },
        check: these => {
            const shownByDate = new Map(these.map(pw => [pw.date, pw.shown]));
            return { shownFor: (/** @type {string} */ _n, /** @type {string} */ date) => shownByDate.get(date) ?? null, removed: [] };
        },
    });
    restored.push(...await sendWrites(plan.restore, log.id));
    // Leave the Save wrote over an absence goes back to the absence (al-leave-log.js → `planUndo`): a
    // rewrite at the fixed id, checked to find the Save's leave row still there, unchanged — so a change
    // since refuses it and the day is kept, as for a delete. No mark: the rules take one on leave alone.
    // The days an earlier press already rewrote are counted with this press's.
    /** @type {string[]} */ const reabsent = [...plan.alreadyAbsent, ...await sendWrites(plan.reabsence, null)];
    // …and leave it wrote over a shift goes back to the shift, the same way: no mark, a shift is not leave.
    /** @type {string[]} */ const reshifted = [...plan.alreadyShift, ...await sendWrites(plan.reshift, null)];
    // …and each allowance it set goes back to what it was, checked (header).
    const { back: allowancesBack, kept: allowancesKept } = await putAllowancesBack(log, undoneBy);
    // Nothing taken back, nothing gone and nothing put back: every day was changed by somebody since, and
    // the log claims no undo that never happened. Anything else is marked (header): gone now, or back now,
    // by this press or an earlier one cut short — either way the Save no longer has it.
    if (!removed.length && !plan.gone.length && !restored.length && !reabsent.length && !reshifted.length && !allowancesBack.length) {
        return { removed, kept: kept.sort(), gone: plan.gone, restored, reabsent, reshifted, allowancesBack, allowancesKept, logged: 'nothing' };
    }
    const ref = doc(db, COLLECTIONS.alUploads, log.id);
    // An added day put back as an absence is taken back as surely as a deleted one: it is no longer the Save's.
    const undone = [...new Set([...removed, ...plan.gone, ...reabsent, ...reshifted])].sort();
    const logged = await writeWithClaimRetry(() => runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return 'missing';
        if ('undoneAt' in (snap.data() ?? {})) return 'already';
        // `restored` only on a log that removed: the rules refuse it on one that did not.
        tx.update(ref, { undoneAt: serverTimestamp(), undoneBy, undone, ...(Array.isArray(snap.data()?.removed) ? { restored: restored.sort() } : {}) });
        return 'written';
    }));
    return { removed: removed.sort(), kept: kept.sort(), gone: plan.gone, restored: restored.sort(), reabsent: reabsent.sort(),
        reshifted: reshifted.sort(), allowancesBack, allowancesKept, logged: /** @type {'written'|'already'|'missing'} */ (logged) };
}

/**
 * Put back each allowance a Save set (header): one transaction each, which reads the document and acts on
 * what it holds then (`undoAllowanceStep`) — the old figure written back, by whoever undoes it, or the
 * document removed where there was none. A failure other than a refusal stops the Undo before its mark, as
 * a day's does, so pressing it again finishes it. An entry that does not parse is left alone.
 * @param {import('./al-leave-log.js').UploadLog} log @param {string} undoneBy
 * @returns {Promise<{ back: Array<{ name: string, year: number, old: number|null }>, kept: Array<{ name: string, year: number }> }>}
 */
async function putAllowancesBack(log, undoneBy) {
    /** @type {Array<{ name: string, year: number, old: number|null }>} */ const back = [];
    /** @type {Array<{ name: string, year: number }>} */ const kept = [];
    for (const raw of Array.isArray(log.allowances) ? log.allowances : []) {
        const entry = parseAllowanceEntry(raw);
        if (!entry) continue;
        const ref = doc(db, COLLECTIONS.alAllowances, allowanceDocId(entry.year, entry.name));
        const step = await withSlowSaveNotice(writeWithClaimRetry(() => runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
            const snap = await tx.get(ref);
            const verdict = undoAllowanceStep(entry, snap.exists() ? (snap.data() ?? {}) : null, log);
            if (verdict !== 'put-back') return verdict;
            if (entry.old === null) tx.delete(ref);
            // Which file the old figure came from is not in the log, so the restored figure names none.
            else tx.set(ref, { memberName: entry.name, year: entry.year, allowance: entry.old, source: 'leave_sheet', fileDigest: '',
                setAt: serverTimestamp(), setBy: undoneBy });
            return verdict;
        })), { batched: true, held: false });
        if (step === 'kept') kept.push({ name: entry.name, year: entry.year });
        else back.push({ name: entry.name, year: entry.year, old: entry.old });
    }
    return { back, kept };
}

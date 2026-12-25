// @ts-check
/**
 * al-line-move-save.js — booked leave put right for a new line, one person at a time, against Firestore. WHAT changes
 * is al-line-move.js's; this plans the writes, sends them, and takes them back. The card is operations-line-move.js.
 *
 * ── THE LEAVE AND ITS RECORD ARE ONE WRITE ── A confirmation covers one person, so their days fit one transaction, and
 * the record its Undo needs (`leaveMoves`, DATA_MODEL.md) goes in it. Everything lands or nothing does: no read-back,
 * and no Save that could not be recorded.
 *
 * ── CHECKED ── Each day must still be what the check read (`commitIfUnchanged`, admin-override-store.js): leave gone,
 * changed or booked since refuses the whole person, naming the days. A day left as it is is checked too, or the receipt
 * would say "left" of one somebody has just changed. After a lost answer the record itself says whether it landed.
 * Never held offline: it would land unchecked, hours later.
 *
 * ── THE UNDO ── The leave sheet's own planner (`planUndo`, al-leave-log.js): a day still carrying this record's id is
 * taken back, a day given back is put back as it was, and a day changed since is left alone and named. A day left as it
 * is has nothing to take back: with its record undone, the card asks about it again.
 *
 * ── KEPT FOR A YEAR ── A record names a colleague against their leave, so each confirmation clears those of moves over
 * a year old, by the server's clock. Nothing here quotes a name into the console.
 */

import { db, collection, query, where, getDocs, doc, writeBatch, serverTimestamp, writeWithClaimRetry, trustedNow, COLLECTIONS } from './firebase-client.js';
import { buildOverrideWrite } from './override-utils.js';
import { dayKey, removeFor, writeFor } from './al-leave-plan.js';
import { planUndo } from './al-leave-log.js';
import { CACHED_READ, STORE_UNLOADED, mayHaveLanded } from './al-leave-save.js';
import { withSlowSaveNotice } from './slow-save.js';
import { NO_SERVER_CODES } from './claim-retry.js';
import { APP_VERSION } from './roster-data.js';
import { formatISO } from './date-format.js';

/** @typedef {import('./al-line-move.js').LineMove} LineMove */
/** @typedef {import('./al-leave-plan.js').PlannedWrite} PlannedWrite */
/**
 * @typedef {{ id: string, memberName: string, moveFrom: string, savedAt?: any, savedBy: string, appVersion: string, added: string[],
 *             removed: string[], removedReplaced: string[], removedYears: string[], left?: string[], undoneAt?: any }} MoveRecord
 *   `left`: the days left as they are; absent on a record written before 23 Dec 2026
  * @typedef {{ ok: boolean, why: null|'changed'|'offline'|'unsure'|'failed', dates: string[], err: unknown }} Sent
  *   `why` 'changed': a day was not what the check read, so nothing was written, and `dates` names it; 'unsure': an
  *   answer that does not prove nothing landed (al-leave-save.js → `mayHaveLanded`);
  *   `err`: for the words that tell an unknown outcome from a failure (claim-retry.js)
  */

/** Records of moves older than this are cleared (header). */
const KEEP_DAYS = 365;

/** Admin's checked commit, loaded when it is first needed. */
const adminStore = () => import('./admin-override-store.js').catch((/** @type {unknown} */ err) => {
    throw Object.assign(new Error('the checked commit could not be loaded'), { code: STORE_UNLOADED, cause: err });
});

/**
 * The writes that put one person right, and the record that undoes them. Pure.
 * @param {{ move: LineMove, records: any[], changedBy: string }} a `records`: the rows `move` was read from
 * @returns {{ writes: PlannedWrite[], leaves: PlannedWrite[], record: Omit<MoveRecord, 'id'|'savedAt'> }} `leaves`: what
 *   the days left would have been: checked, never written
 */
export function planMove({ move, records, changedBy }) {
    const { name } = move;
    const mine = records.filter(r => r.memberName === name);
    const back = move.back.map(date => removeFor({ name, date, mine }));
    const add = move.add.map(({ date, leaveYear }) => writeFor({ kind: 'add', name, date, mine, leaveYear, changedBy }));
    const leaves = move.leaving.map(date => (move.marked.includes(date) ? removeFor({ name, date, mine })
        : writeFor({ kind: 'add', name, date, mine, leaveYear: null, changedBy })));
    return { writes: [...back, ...add], leaves, record: { memberName: name, moveFrom: move.from, savedBy: changedBy, appVersion: APP_VERSION,
        added: add.map(w => dayKey(name, w.date)), removed: back.map(w => dayKey(name, w.date)),
        removedReplaced: back.filter(w => w.replacedFrom).map(w => `${dayKey(name, w.date)}|${w.replacedFrom}`),
        removedYears: back.filter(w => typeof w.shown?.leaveYear === 'number').map(w => `${dayKey(name, w.date)}|${w.shown.leaveYear}`),
        left: move.leaving.map(date => dayKey(name, date)) } };
}

/**
 * The records of every move from `since` on, newest first; refused when answered from the cache.
 * @param {string} since 'YYYY-MM-DD', the earliest move on the card @returns {Promise<MoveRecord[]>}
 */
export async function readMoveRecords(since) {
    const snap = await getDocs(query(collection(db, COLLECTIONS.leaveMoves), where('moveFrom', '>=', since)));
    if (snap?.metadata?.fromCache) throw Object.assign(new Error('read served from the offline cache'), { code: CACHED_READ });
    /** @type {any[]} */ const out = [];
    snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => out.push({ ...d.data(), id: d.id }));
    const at = (/** @type {MoveRecord} */ r) => r.savedAt?.toMillis?.() ?? 0;
    return out.sort((a, b) => at(b) - at(a));
}

/** Send one checked transaction and say how it ended.
 * @param {(store: typeof import('./admin-override-store.js')) => Promise<unknown>} commit @returns {Promise<Sent>} */
async function send(commit) {
    if (globalThis.navigator?.onLine === false) return { ok: false, why: 'offline', dates: [], err: null };
    /** @type {string|undefined} */ let refused;
    try {
        const store = await adminStore();
        refused = store.DELETE_REFUSED;
        await withSlowSaveNotice(writeWithClaimRetry(() => commit(store)), { batched: true, held: false });
        return { ok: true, why: null, dates: [], err: null };
    } catch (err) {
        const e = /** @type {{ code?: string, name?: string, dates?: string[] }|null|undefined} */ (err);
        if (refused && e?.code === refused) return { ok: false, why: 'changed', dates: e?.dates ?? [], err };
        console.error('[leave move] not saved:', e?.code ?? e?.name ?? 'unknown');
        // A store that never loaded sent nothing.
        const why = NO_SERVER_CODES.has(e?.code) ? 'offline' : refused && mayHaveLanded(e?.code) ? 'unsure' : 'failed';
        return { ok: false, why, dates: [], err };
    }
}

/** The rows a set of writes must still find as read, and the empty days it must still find empty. @param {PlannedWrite[]} writes */
const checksFor = writes => ({ rows: writes.flatMap(w => (w.shown?.id === w.fixedId && w.fields ? [w.shown, ...w.replaces] : w.replaces)),
    mustBeAbsent: writes.filter(w => w.fields && w.shown?.id !== w.fixedId).map(w => w.fixedId) });

/**
 * Put one person's leave right (header).
 * @param {{ move: LineMove, records: any[], changedBy: string }} a @returns {Promise<Sent>}
 */
export async function saveMove(a) {
    const { writes, leaves, record } = planMove(a);
    const ref = doc(collection(db, COLLECTIONS.leaveMoves));   // one id for every attempt: the leave carries it
    const { rows, mustBeAbsent } = checksFor([...writes, ...leaves]);
    const sent = await send(store => store.commitIfUnchanged(rows, tx => {
        for (const w of writes) {
            for (const r of w.replaces) tx.delete(doc(db, COLLECTIONS.overrides, r.id));
            if (w.fields) tx.set(doc(db, COLLECTIONS.overrides, w.fixedId), buildOverrideWrite(w.fields, serverTimestamp(), { uploadId: ref.id }));
        }
        tx.set(ref, { ...record, savedAt: serverTimestamp() });
    }, { mustBeAbsent, mustExistFirst: [...writes, ...leaves].filter(w => !w.fields).flatMap(w => w.replaces.map(r => r.id)),
        record: { ref, landed: now => now !== null } }));
    if (sent.ok) void clearOldRecords();
    return sent;
}

/**
 * Take one confirmation back (header).
 * @param {{ record: MoveRecord, records: any[], undoneBy: string }} a `records`: the person's rows, read just now
 * @returns {Promise<Sent & { undone: string[], restored: string[], kept: string[] }>} days as `dayKey`s
 */
export async function undoMove({ record, records, undoneBy }) {
    const plan = planUndo({ log: /** @type {import('./al-leave-log.js').UploadLog} */ (/** @type {unknown} */ (record)), recordsByName: new Map([[record.memberName, records]]), undoneBy });
    const undone = [...plan.remove.map(r => dayKey(r.memberName, r.date)), ...plan.gone].sort();
    const restored = [...plan.restore.map(w => dayKey(record.memberName, w.date)), ...plan.already].sort();
    const said = { undone, restored, kept: plan.kept };
    // Every day changed since: no Undo is claimed, unless the record also holds days left as they are, which the
    // Undo puts back to be asked about.
    if (!undone.length && !restored.length && !record.left?.length) return { ok: true, why: null, dates: [], err: null, ...said };
    const ref = doc(db, COLLECTIONS.leaveMoves, record.id);
    const sent = await send(store => store.commitIfUnchanged(plan.remove, tx => {
        for (const r of plan.remove) tx.delete(doc(db, COLLECTIONS.overrides, r.id));
        for (const w of plan.restore) if (w.fields) tx.set(doc(db, COLLECTIONS.overrides, w.fixedId), buildOverrideWrite(w.fields, serverTimestamp(), { uploadId: record.id }));
        /** @type {import('firebase/firestore').Transaction} */ (/** @type {unknown} */ (tx)).update(ref, { undoneAt: serverTimestamp(), undoneBy, undone, restored });
    }, { mustBeAbsent: checksFor(plan.restore).mustBeAbsent, mustExistFirst: plan.remove.map(r => r.id),
        record: { ref, landed: now => !!now && 'undoneAt' in now } }));
    return { ...sent, ...said };
}

/** Clear the records of moves over a year old (header). Housekeeping: a failure is tried again next time. */
async function clearOldRecords() {
    try {
        const now = await trustedNow();
        if (now === null) return;
        const day = new Date(now);
        const before = formatISO(new Date(day.getFullYear(), day.getMonth(), day.getDate() - KEEP_DAYS));
        const snap = await getDocs(query(collection(db, COLLECTIONS.leaveMoves), where('moveFrom', '<', before)));
        if (snap?.metadata?.fromCache) return;
        /** @type {string[]} */ const ids = [];
        snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => ids.push(d.id));
        if (!ids.length) return;
        // A batch commits once, even a commit that failed: each attempt builds its own.
        await writeWithClaimRetry(() => {
            const batch = writeBatch(db);
            for (const id of ids.slice(0, 450)) batch.delete(doc(db, COLLECTIONS.leaveMoves, id));
            return batch.commit();
        });
    } catch (err) {
        console.error('[leave move] old records were not cleared:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? 'unknown');
    }
}

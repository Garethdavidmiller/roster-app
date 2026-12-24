// @ts-check
// Fake of https://www.gstatic.com/firebasejs/<ver>/firebase-firestore.js — a RECORDER with a small
// in-memory store behind it. See state.mjs for why it records rather than counts.
import { state } from './state.mjs';

// A document's fields are whatever the client wrote, so `any` in them is honest: the fake stores them as given.
/** @typedef {Record<string, any>} DocData */
/** @typedef {{ kind: 'collection', col: string }} CollectionRef */
/** @typedef {{ kind: 'doc', col: string, id: string, path: string }} DocRef */
/** @typedef {{ kind: 'where', field: string, opStr: string, value: unknown }
 *   | { kind: 'orderBy', field: string, dir: string } | { kind: 'limit', n: number }} Constraint */
/** @typedef {{ kind: 'query', col: string, constraints: Constraint[] }} Query */
/** @typedef {{ id: string, exists: () => boolean, data: () => DocData | undefined,
 *   metadata: { fromCache: boolean, hasPendingWrites: boolean } }} Snapshot */

export const SERVER_TS = Object.freeze({ __fake: 'serverTimestamp' });
const db = { __fake: 'firestore' };

export function initializeFirestore() { return db; }
export function getFirestore() { return db; }
export function persistentLocalCache() { return {}; }
export function serverTimestamp() { return SERVER_TS; }
/** @param {number} n */
export function increment(n) { return { __fake: 'increment', n }; }
export function deleteField() { return { __fake: 'deleteField' }; }
export class FieldPath { constructor(/** @type {string[]} */ ...segments) { this.segments = segments; } }

/** @param {unknown} _db @param {string} name @returns {CollectionRef} */
export function collection(_db, name) { return { kind: 'collection', col: name }; }
/** `doc(collectionRef, id?)` or `doc(db, col, id)`. @param {any} base @param {...string} rest @returns {DocRef} */
export function doc(base, ...rest) {
    if (base && base.kind === 'collection') {
        const id = rest[0] ?? `auto_${state.ops.length}_${Math.random().toString(36).slice(2, 8)}`;
        return { kind: 'doc', col: base.col, id, path: `${base.col}/${id}` };
    }
    const [col, id] = rest;
    return { kind: 'doc', col, id, path: `${col}/${id}` };
}
/** @param {string} field @param {string} opStr @param {unknown} value @returns {Constraint} */
export function where(field, opStr, value) { return { kind: 'where', field, opStr, value }; }
/** @param {string} field @returns {Constraint} */
export function orderBy(field, dir = 'asc') { return { kind: 'orderBy', field, dir }; }
/** @param {number} n @returns {Constraint} */
export function limit(n) { return { kind: 'limit', n }; }
/** @param {CollectionRef} ref @param {...Constraint} constraints @returns {Query} */
export function query(ref, ...constraints) { return { kind: 'query', col: ref.col, constraints }; }

/** @param {string} path */
function failIfArmed(path) {
    for (const [prefix, armed] of state.failNext) {
        if (!path.startsWith(prefix)) continue;
        // A bare code fails once; { code, times } fails that many writes in a row.
        const { code, times = 1 } = typeof armed === 'string' ? { code: armed } : armed;
        if (times <= 1) state.failNext.delete(prefix); else state.failNext.set(prefix, { code, times: times - 1 });
        throw Object.assign(new Error(code), { code });
    }
}
/** A copy the caller cannot mutate the store through — except a Timestamp (anything with `toMillis`),
 *  which is passed as-is: structuredClone would strip the method the retention rules read.
 *  @param {any} v  a stored value, of whatever shape the client wrote @returns {any} */
function clone(v) {
    if (!v || typeof v !== 'object' || typeof v.toMillis === 'function') return v;
    if (Array.isArray(v)) return v.map(clone);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
}
/** A Firestore Timestamp stand-in: the one method the client's helpers call. */
/** @param {number} ms */
export function fakeTimestamp(ms) { return { toMillis: () => ms }; }
/** @param {string} path @param {string} id @returns {Snapshot} */
function snap(path, id) {
    const data = state.docs.get(path);
    return { id, exists: () => data !== undefined, data: () => (data === undefined ? undefined : clone(data)),
        metadata: { fromCache: state.fromCache, hasPendingWrites: state.queued.has(path) } };
}
/** @param {DocData} into @param {DocData} patch @returns {DocData} */
function merge(into, patch) {
    for (const [k, v] of Object.entries(patch)) {
        if (v && typeof v === 'object' && !Array.isArray(v) && !v.__fake && into[k] && typeof into[k] === 'object') merge(into[k], v);
        else into[k] = v;
    }
    return into;
}

/**
 * AN `undefined` FIELD IS REFUSED, as the real SDK refuses it (the app does not set `ignoreUndefinedProperties`): kept, it
 * made a save that throws on every phone pass here. @param {any} v a write's data @param {string} [at]
 */
export function refuseUndefined(v, at = '') {
    if (v === undefined) throw Object.assign(new Error(`Unsupported field value: undefined (found in field ${at})`), { code: 'invalid-argument' });
    if (v && typeof v === 'object' && !v.__fake && !(v instanceof Date) && typeof v.toMillis !== 'function') for (const [k, x] of Object.entries(v)) refuseUndefined(x, at ? `${at}.${k}` : k);
}

/** Wait, once, for a write the test is holding open (`state.holdNext`). @param {string} path */
async function heldUntilReleased(path) {
    for (const [prefix, gate] of state.holdNext) {
        if (!path.startsWith(prefix)) continue;
        state.holdNext.delete(prefix);
        await gate;
        return;
    }
}
/**
 * OFFLINE, A WRITE IS NOT ANSWERED UNTIL THE CONNECTION COMES BACK (12 Dec 2026). The real SDK puts it in this
 * device's cache at once — a read sees it, and its snapshot says `hasPendingWrites` — and settles the promise only
 * when the server acknowledges it. This fake used to resolve at once, so a page that awaited an offline save and
 * then said "Saved" passed here and froze on a phone. `goOnline()` (state.mjs) is the connection returning; a
 * refusal armed with `failNext` is the SERVER's, so it is met only then.
 * @param {string} path
 */
async function sentWhenOnline(path) {
    if (!state.fromCache) return;
    state.queued.add(path);
    await new Promise((resolve) => state.offlineWaiters.push(() => resolve(undefined)));
    state.queued.delete(path);
}
/** @param {DocRef} ref @param {DocData} data @param {{ merge?: boolean }} [opts] */
export async function setDoc(ref, data, opts) {
    refuseUndefined(data);
    state.ops.push({ op: 'set', path: ref.path, data, opts });
    await heldUntilReleased(ref.path);
    const prev = state.docs.get(ref.path);
    if (state.fromCache) state.docs.set(ref.path, opts && opts.merge && prev ? merge({ ...prev }, data) : { ...data });
    await sentWhenOnline(ref.path);
    failIfArmed(ref.path);
    state.docs.set(ref.path, opts && opts.merge && prev ? merge(prev, data) : { ...data });
}
/** `(ref, data)` or `(ref, field, value)`. @param {DocRef} ref @param {DocData | FieldPath | string} data @param {...any} rest */
export async function updateDoc(ref, data, ...rest) {
    // The (ref, FieldPath, value) form — how the usage prune deletes a key that is not a valid dotted
    // path. Recorded as the path's SEGMENTS, so a test can tell it from a dotted string, which the
    // real SDK rejects synchronously.
    if (data instanceof FieldPath || typeof data === 'string') {
        const segments = data instanceof FieldPath ? data.segments : null;
        state.ops.push({ op: 'update', path: ref.path, field: data, segments, value: rest[0] });
        failIfArmed(ref.path);
        if (segments && rest[0] && rest[0].__fake === 'deleteField') {
            const cur = state.docs.get(ref.path);
            let node = cur;
            for (const seg of segments.slice(0, -1)) node = node?.[seg];
            if (node) delete node[segments[segments.length - 1]];
        }
        return;
    }
    refuseUndefined(data);
    state.ops.push({ op: 'update', path: ref.path, data });
    await sentWhenOnline(ref.path);
    failIfArmed(ref.path);
    state.docs.set(ref.path, merge(state.docs.get(ref.path) || {}, data));
}
/** @param {DocRef} ref */
export async function deleteDoc(ref) {
    state.ops.push({ op: 'delete', path: ref.path });
    await sentWhenOnline(ref.path);
    failIfArmed(ref.path);
    state.docs.delete(ref.path);
}
/** @param {CollectionRef} colRef @param {DocData} data */
export async function addDoc(colRef, data) {
    refuseUndefined(data);
    const ref = doc(colRef);
    state.ops.push({ op: 'add', path: ref.path, col: colRef.col, data });
    await sentWhenOnline(ref.path);
    failIfArmed(ref.path);
    state.docs.set(ref.path, { ...data });
    return ref;
}
/** @param {DocRef} ref */
export async function getDoc(ref) {
    failIfArmed(`read:${ref.path}`);
    // Offline, the real SDK answers from the cache, and a document the cache does not hold REJECTS
    // rather than resolving as missing (`readDocumentViaSnapshotListener`).
    if (state.fromCache && !state.docs.has(ref.path)) {
        throw Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' });
    }
    return snap(ref.path, ref.id);
}
/** A stored value as a query orders it: a Timestamp by its millis, anything else as it is. @param {any} v */
const sortKey = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v);

/**
 * A query's answer from rows of [id, data]: its `where`s (only `==`), then EVERY `orderBy` in turn, each in its own
 * direction, then its `limit` — the order Firestore applies them. Pure and exported, so a harness with a store of its
 * own (documents-client.test.mjs) answers a query by the same rules as this fake, never by a second copy of them.
 *
 * orderBy is APPLIED, not recorded and ignored (docs-notifs-1, 18 Dec 2026): "the latest" Huddle, Circular and
 * Newsletter IS `orderBy('date', 'desc'), limit(1)`, and while this fake answered in insertion order a client flipped
 * to 'asc' — every member's ☰ menu opening the OLDEST document still kept — passed every test. Ties keep the
 * insertion order (a stable sort), so a query with no orderBy answers exactly as it did before.
 * @param {Array<[string, DocData]>} rows @param {Constraint[]} constraints
 * @returns {Array<[string, DocData]>}
 */
export function applyQuery(rows, constraints = []) {
    const wheres = constraints.filter((c) => c.kind === 'where');
    // Only what this fake genuinely implements. Any other operator used to MATCH EVERYTHING, so the
    // first test of a range query would have passed for the wrong reason (external review, 25 Sep).
    for (const w of wheres) if (w.opStr !== '==') throw new Error(`fake query: where('${w.field}', '${w.opStr}') is not implemented`);
    const orders = constraints.filter((c) => c.kind === 'orderBy');
    for (const o of orders) if (o.dir !== 'asc' && o.dir !== 'desc') throw new Error(`fake query: orderBy('${o.field}', '${o.dir}') is not a direction`);
    const cap = constraints.filter((c) => c.kind === 'limit').map((c) => c.n).pop();
    let out = rows.filter(([, data]) => wheres.every((w) => data[w.field] === w.value));
    if (orders.length) {
        out = [...out].sort((a, b) => {
            for (const { field, dir } of orders) {
                const x = sortKey(a[1][field]); const y = sortKey(b[1][field]);
                if (x === y) continue;
                return (x < y ? -1 : 1) * (dir === 'desc' ? -1 : 1);
            }
            return 0;
        });
    }
    // limit() is APPLIED, not ignored: a caller that asks for one row too few must get one row too
    // few, or a "fetch cap + 1 to detect overflow" rule is untestable.
    return cap === undefined ? out : out.slice(0, cap);
}

/** @param {Query} q */
export async function getDocs(q) {
    const col = q.col;
    const constraints = q.constraints || [];
    const wheres = constraints.filter((c) => c.kind === 'where');
    const cap = constraints.filter((c) => c.kind === 'limit').map((c) => c.n).pop();
    state.reads.push({ col, wheres: wheres.map((w) => ({ field: w.field, value: w.value })), limit: cap ?? null });
    const rows = /** @type {Array<[string, DocData]>} */ ([...state.docs.entries()]
        .filter(([p]) => p.startsWith(`${col}/`))
        .map(([p, data]) => [p.slice(col.length + 1), data]));
    const docs = applyQuery(rows, constraints).map(([id]) => snap(`${col}/${id}`, id));
    // An offline query RESOLVES from the cache, empty included — it never rejects for want of a server.
    return { docs, size: docs.length, empty: docs.length === 0, metadata: { fromCache: state.fromCache } };
}
export const getDocsFromCache = getDocs;
// The cache read is getDoc's answer, and is RECORDED, so a test can say a check asked the cache.
/** @param {DocRef} ref */
export async function getDocFromCache(ref) { state.cacheReads.push(ref.path); return getDoc(ref); }
// The SERVER-only read, which the document upload asks after a refused write (documents-client.js).
// Offline it rejects whether or not the cache holds the document — that is what it is for.
/** @param {DocRef} ref */
export async function getDocFromServer(ref) {
    failIfArmed(`read:${ref.path}`);
    if (state.fromCache) throw Object.assign(new Error('Failed to get document from server.'), { code: 'unavailable' });
    return snap(ref.path, ref.id);
}
/**
 * A QUERY's listener answers once, with what `getDocs` would (the Huddle's latest-document listener,
 * documents-client.js `subscribeToLatestHuddle`); any other listener is never called. Answered on a later
 * microtask, as the SDK's first snapshot is, never inside the call that attached it.
 * @param {any} target @param {...any} rest  `(options?, onNext, onError?)`
 */
export function onSnapshot(target, ...rest) {
    const [onNext, onError] = rest.filter((a) => typeof a === 'function');
    let live = true;
    if (target && target.kind === 'query' && onNext) {
        getDocs(target).then((s) => { if (live) onNext(s); }, (e) => { if (live) onError?.(e); });
    }
    return () => { live = false; };
}
export function writeBatch() {
    /** @type {Array<() => Promise<void>>} */
    const pending = [];
    return {
        set: (/** @type {DocRef} */ ref, /** @type {DocData} */ data, /** @type {{ merge?: boolean }} */ opts) => pending.push(() => setDoc(ref, data, opts)),
        update: (/** @type {DocRef} */ ref, /** @type {DocData} */ data) => pending.push(() => updateDoc(ref, data)),
        delete: (/** @type {DocRef} */ ref) => pending.push(() => deleteDoc(ref)),
        // Offline, every write of the batch is in the cache at once and the commit waits for the server as one.
        commit: async () => { if (state.fromCache) { await Promise.all(pending.map((p) => p())); return; } for (const p of pending) await p(); },
    };
}
/** The SDK's wait for this device's queued writes (v25.95): RECORDED with the instance it was asked
 *  about, and open until `state.pendingWrites` settles — at once when nothing is queued. @param {unknown} fs */
export async function waitForPendingWrites(fs) {
    state.ops.push({ op: 'waitForPendingWrites', path: '', db: fs });
    await state.pendingWrites;
}
/** @template T @param {unknown} _db @param {(tx: any) => Promise<T>} fn  the client's transaction body */
export async function runTransaction(_db, fn) {
    // A transaction must read from the SERVER, so offline it is refused rather than queued, as the real SDK's is.
    if (state.fromCache) throw Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' });
    return fn({ get: getDoc, set: (/** @type {DocRef} */ r, /** @type {DocData} */ d, /** @type {{ merge?: boolean }} */ o) => setDoc(r, d, o), update: updateDoc, delete: deleteDoc });
}

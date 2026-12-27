// @ts-check
/**
 * test/lib/fake-firestore.mjs — ONE PRETEND FIRESTORE FOR THE UNIT TESTS, AND IT KEEPS EVERYTHING IT IS GIVEN (25 Dec 2026).
 *
 * `firebase-client.js` loads the SDK from gstatic, so every unit test of a module that saves stands a pretend one in
 * its place. Each file wrote its own: three copies of the transaction loop, three shapes of document reference, and
 * stand-ins that answered `set: () => {}` and so could assert nothing about a payload. This is the one to use instead.
 *
 * WHAT IT MODELS, because a save depends on it:
 *   · a SERVER of documents, each with a version. A transaction whose reads went stale before its commit runs its
 *     function AGAIN (five times, then `aborted`), and a commit can land with its answer lost, when it also runs again;
 *   · a commit of more than 500 writes is refused whole, a batch commits once, and an update needs its document;
 *   · a field that is `undefined` is refused as it is handed over, as the real SDK refuses it;
 *   · `serverTimestamp()` is a marker until the write lands, and then the server's clock, one time for the commit;
 *   · a read the server did not answer: failed, parked, or answered from this device (`metadata.fromCache`).
 *
 * WHAT IT RECORDS: every query, every document read, every write handed to a batch or a transaction whether or not it
 * landed (`units`), and the ones that did (`commits`). STRICT: a function the test did not name in `uses` throws when
 * called, a collection or filter outside the lists given throws, and so does an export `firebase-client.js` lacks.
 *
 * `fakeFirestore(mock, options)` must run BEFORE the module under test is imported. It imports nothing that reaches
 * firebase-client.js: the collection names and the export list are read from that file's text.
 */
import { readFileSync } from 'node:fs';
import { runWithClaimRetry } from '../../claim-retry.js';
import { refuseUndefined } from '../../test-fixtures/firebase-sdk/firebase-firestore.mjs';

const CLIENT = new URL('../../firebase-client.js', import.meta.url);
const SOURCE = readFileSync(CLIENT, 'utf8');
/** Every name the real module exports. */
const REAL_EXPORTS = new Set([
    ...[...SOURCE.matchAll(/^export\s+(?:async\s+)?(?:const|function)\s+([\w$]+)/gm)].map(m => m[1]),
    ...[...SOURCE.matchAll(/^export\s*\{([^}]*)\}/gm)].flatMap(m => m[1].replace(/\/\/.*$/gm, '').split(',').map(n => n.trim())).filter(Boolean),
]);
/** The real collection names, never a copy of them. @type {Readonly<Record<string, string>>} */
const COLLECTIONS = Object.freeze(Object.fromEntries(
    [...(/^export const COLLECTIONS = \{([^}]*)\}/m.exec(SOURCE)?.[1] ?? '').matchAll(/(\w+):\s*'([^']+)'/g)].map(m => [m[1], m[2]])));
if (REAL_EXPORTS.size < 20 || !COLLECTIONS.overrides) throw new Error('fake Firestore: firebase-client.js could not be read for its exports');

/** @typedef {Record<string, any>} Data */
/** @typedef {{ collection: string, id: string, path: string }} Ref */
/** @typedef {{ field: string, op: string, value: any }} Where */
/** @typedef {{ collection: string, wheres: Where[], order: Array<{ field: string, dir: string }>, limit: number|null }} Query */
/** @typedef {{ op: 'set'|'update'|'delete', collection: string, id: string, path: string, data?: Data, options?: Data }} Op */
/** One batch, or one run of a transaction's function. @typedef {{ kind: 'batch'|'tx', ops: Op[], state: 'open'|'sent'|'landed'|'refused' }} Unit */
/** Rows a read hands back: `_pending` names the stamps of a save this device has not sent, with its estimate of each;
 *  `fromCache` on the array marks an answer the server did not give.
 *  @typedef {Array<Data & { id: string, _pending?: Record<string, Date> }> & { fromCache?: boolean }} Rows */
/** WHICH reads or commits a control applies to, and what it does to them. `via`: 'getDocs' | 'getDoc' for a read, 'batch' |
 *  'tx' for a commit. `collection`: one the read asks, or the commit read or wrote. `after` of them go through first;
 *  then `times` of them are met (counted down in place, so a test can read what is left).
 *  @typedef {{ collection?: string, via?: string, after: number, times: number, code?: string, error?: unknown, empty?: boolean }} Rule */
/** @typedef {{ uses: string[], extra?: Record<string, unknown>, auth?: { currentUser: any }, collections?: string[], documents?: string[],
 *      filters?: string[], answers?: Record<string, (q: Query) => Rows | Promise<Rows>> }} Options */

const TIMESTAMP = Object.freeze({ serverTimestamp: true });
/** @param {number} ms */
const stamp = ms => ({ toMillis: () => ms, toDate: () => new Date(ms) });
/** @param {string} code @param {string} message */
const failure = (code, message) => Object.assign(new Error(message), { code });
/** @param {string} path @returns {Ref} */
const refAt = path => { const cut = path.indexOf('/'); return Object.freeze({ collection: path.slice(0, cut), id: path.slice(cut + 1), path }); };
/** @type {Record<string, (a: any, b: any) => boolean>} */
const COMPARE = { '==': (a, b) => a === b, in: (a, b) => b.includes(a), '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };

/**
 * The rows a query selects, as Firestore would: filtered, sorted, capped. For an `answers` hook that keeps its own rows.
 * @template {Data} T @param {T[]} rows @param {Query} q @returns {T[]}
 */
export function matching(rows, q) {
    let out = rows.filter(r => q.wheres.every(w => {
        if (!COMPARE[w.op]) throw new Error(`fake Firestore: it cannot answer "${w.field} ${w.op}"`);
        return COMPARE[w.op](r[w.field], w.value);
    }));
    for (const { field, dir } of [...q.order].reverse()) {
        out = [...out].sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
    }
    return q.limit === null ? out : out.slice(0, q.limit);
}

/** The first rule due for this read or commit, counted as met.
 *  @template {Rule} R @param {R[]} rules @param {string} via @param {string[]} collections @returns {R|null} */
function due(rules, via, collections) {
    for (const r of rules) {
        if (r.times <= 0 || (r.via && r.via !== via) || (r.collection && !collections.includes(r.collection))) continue;
        if (r.after > 0) { r.after--; continue; }
        r.times--;
        return r;
    }
    return null;
}

export class FakeFirestore {
    /** The `db` every call must be handed. */ db = Object.freeze({ fake: 'firestore' });
    /** What `serverTimestamp()` hands out. A write that lands holds the server's time in its place. */ TIMESTAMP = TIMESTAMP;
    /** The server's clock, in ms: each commit that lands takes the next one. It never goes back, `reset()` included. */
    clock = 1_800_000_000_000;

    // ── What it recorded ──
    /** Every query a `getDocs` asked, as it was put. @type {Query[]} */ queries = [];
    /** Every document a `getDoc` read; and every one read inside a transaction. @type {Ref[]} */ docReads = [];
    /** @type {Ref[]} */ txReads = [];
    /** Every batch built and every run of a transaction's function, with the writes it was handed. @type {Unit[]} */ units = [];
    /** The units that LANDED, in the order they did. @type {Unit[]} */ commits = [];
    /** Every reference `doc()` handed out, newest last. @type {Ref[]} */ issued = [];
    /** The records each `whenOwnWritesSentFor` was asked about. @type {Ref[][]} */ ownWritesAsked = [];
    /** How many times the claim retry refreshed the token. */ tokenRefreshes = 0;

    // ── What a test sets ──
    /** Runs ONCE, after a transaction has read and before it commits: a colleague's write in the gap. @type {(() => void)|null} */
    betweenReadAndCommit = null;
    /** Commits of a transaction that LAND with their answer lost (`unavailable`): Firestore then runs the function again
     *  (the SDK's transaction_runner.ts → isRetryableTransactionError), and the re-run reads the commit's own writes. */
    landsUnanswered = 0;
    /** Called as each batch or transaction commits, before anything lands; may throw, or wait. @type {((unit: Unit) => unknown)|null} */
    onCommit = null;
    /** What `whenOwnWritesSentFor` answers: whether this device's own queue drained in time. @type {boolean|Promise<boolean>|(() => boolean|Promise<boolean>)} */
    ownWritesSent = true;
    /** Saves made offline on this device, as [path, data]: they land when the queue drains. @type {Array<[string, Data]>} */ queued = [];
    /** What the write gate refuses every write with, before it starts. @type {unknown} */ refuseWrites = null;
    /** The token refresh fails, as it does on a dead signal. */ refreshFails = false;
    /** What `trustedNow` answers; null is "no server time". Unset, this device's clock. @type {number|null|undefined} */ serverNow = undefined;

    /** @type {Map<string, Map<string, Data>>} */ #cols = new Map();
    /** @type {Map<string, number>} */ #versions = new Map();
    /** @type {Record<'failReads'|'cacheReads'|'failCommits'|'failTransactions', Rule[]>} */
    #rules = { failReads: [], cacheReads: [], failCommits: [], failTransactions: [] };
    /** @type {Array<Rule & { answer: Promise<Rows|undefined> }>} */ #held = [];
    #minted = 0;
    /** @type {Options} */ #options;

    /** @param {import('node:test').MockTracker} mock @param {Options} options */
    constructor(mock, options) {
        this.#options = options;
        const { uses, extra = {}, auth } = options;
        const built = this.#exports();
        /** @type {Record<string, unknown>} */
        const namedExports = { db: this.db, COLLECTIONS, ...(auth && { auth }), ...extra };
        for (const [name, fn] of Object.entries(built)) {
            if (name in extra) continue;
            namedExports[name] = uses.includes(name) ? fn : () => { throw new Error(`fake Firestore: ${name}() was called, and this test did not ask for it (uses)`); };
        }
        for (const name of [...uses, ...Object.keys(namedExports)]) {
            if (!REAL_EXPORTS.has(name)) throw new Error(`fake Firestore: firebase-client.js exports no "${name}"`);
        }
        for (const name of uses) if (!(name in built)) throw new Error(`fake Firestore: it has no ${name}(); hand the test's own in "extra"`);
        mock.module(CLIENT.href, { namedExports });
    }

    // ── The server ──
    /** One collection's documents, by id. A write made here by hand bumps no version: `serverWrite` is a write that lands.
     *  @param {string} name @returns {Map<string, Data>} */
    col = name => this.#cols.get(name) ?? /** @type {Map<string, Data>} */ (this.#cols.set(name, new Map()).get(name));
    /** Every document, by its path ("collection/id"), as a Map reads. */
    server = {
        get: (/** @type {string} */ path) => this.col(refAt(path).collection).get(refAt(path).id),
        has: (/** @type {string} */ path) => this.col(refAt(path).collection).has(refAt(path).id),
        delete: (/** @type {string} */ path) => this.col(refAt(path).collection).delete(refAt(path).id),
        clear: () => { for (const docs of this.#cols.values()) docs.clear(); },
        keys: () => [...this.server].map(([path]) => path),
        get size() { return [...this].length; },
        [Symbol.iterator]: () => [...this.#cols].flatMap(([name, docs]) => [...docs].map(([id, data]) => /** @type {[string, Data]} */ ([`${name}/${id}`, data])))[Symbol.iterator](),
    };
    /** A reference as `doc()` makes one, for a write a test hands over itself. @param {string} path */
    ref = path => refAt(path);
    /** A write that lands on the server — a colleague's, or a seed. Null deletes. @param {string} path @param {Data|null} data */
    serverWrite = (path, data) => this.#land([{ op: data ? 'set' : 'delete', ...refAt(path), ...(data && { data }) }]);

    /** Lands `ops` as one commit: one server time, every version bumped. @param {Op[]} ops */
    #land(ops) {
        const at = stamp(++this.clock);
        const missing = ops.find(o => o.op === 'update' && !this.col(o.collection).has(o.id));
        if (missing) throw failure('not-found', `No document to update: ${missing.path}`);
        for (const o of ops) {
            const docs = this.col(o.collection);
            const data = Object.fromEntries(Object.entries(o.data ?? {}).map(([k, v]) => [k, v === TIMESTAMP ? at : v]));
            if (o.op === 'delete') docs.delete(o.id);
            else docs.set(o.id, o.op === 'update' || o.options?.merge ? { ...docs.get(o.id), ...data } : data);
            this.#versions.set(o.path, (this.#versions.get(o.path) ?? 0) + 1);
        }
    }

    /** Whatever is still in this device's queue lands now. */
    drain = () => { for (const [path, data] of this.queued.splice(0)) this.serverWrite(path, data); };

    // ── The controls: each returns its rule, whose `times` counts down. The newest rule is asked first, and null ends them all ──
    /** @param {'failReads'|'cacheReads'|'failCommits'|'failTransactions'} list @param {Partial<Rule>|null} rule @returns {Rule} */
    #rule(list, rule) {
        const r = { after: 0, times: rule ? Infinity : 0, ...rule };
        if (rule) this.#rules[list].unshift(r); else this.#rules[list].length = 0;
        return r;
    }
    /** Reads that never reach the server (`unavailable`, or `error`). @param {Partial<Rule>|null} [rule] */
    failReads = (rule = {}) => this.#rule('failReads', rule);
    /** Reads answered from this device: `metadata.fromCache`, and with `empty` nothing in them. @param {Partial<Rule>|null} [rule] */
    cacheReads = (rule = {}) => this.#rule('cacheReads', rule);
    /** Commits the server refuses (`permission-denied`, or `code`/`error`); nothing of one lands. @param {Partial<Rule>|null} [rule] */
    failCommits = (rule = {}) => this.#rule('failCommits', rule);
    /** Transactions that never reach a server: refused (`unavailable`, or `error`) before the function runs. @param {Partial<Rule>|null} [rule] */
    failTransactions = (rule = {}) => this.#rule('failTransactions', rule);
    /** Parks the NEXT matching query until the test settles it: with rows, which are its answer as they stand, or with
     *  nothing, when it is answered as it would have been. @param {Partial<Rule>} [rule] */
    holdReads = (rule = {}) => {
        /** @type {(rows?: Rows) => void} */ let resolve = () => {};
        /** @type {(err: unknown) => void} */ let reject = () => {};
        const answer = new Promise((ok, no) => { resolve = ok; reject = no; });
        this.#held.push({ after: 0, times: 1, ...rule, answer });
        return { resolve, reject };
    };

    /** Forget what was recorded; the documents and the controls stay. */
    forget = () => { for (const list of [this.queries, this.docReads, this.txReads, this.units, this.commits, this.issued, this.ownWritesAsked]) list.length = 0; };
    /** A new test: no documents, nothing recorded, every control as it began. In place, because the exports were captured once. */
    reset = () => {
        this.forget();
        this.server.clear(); this.#versions.clear(); this.#held.length = 0; this.queued.length = 0;
        for (const list of Object.values(this.#rules)) list.length = 0;
        Object.assign(this, { betweenReadAndCommit: null, landsUnanswered: 0, onCommit: null, ownWritesSent: true, refuseWrites: null,
            refreshFails: false, serverNow: undefined, tokenRefreshes: 0 });
    };

    /** How many times a transaction's function has run: a re-run is the proof it met a change. */
    get txRuns() { return this.units.filter(u => u.kind === 'tx').length; }

    // ── What the module under test imports ──
    /** @param {Ref} ref @param {Data|undefined} data @param {{ fromCache?: boolean, pending?: Record<string, Date> }} [meta] */
    #snapshot(ref, data, { fromCache = false, pending } = {}) {
        return { id: ref.id, ref, exists: () => data !== undefined, metadata: { fromCache, hasPendingWrites: !!pending },
            // An unsent stamp reads as null, and as this device's estimate of it only when the estimate is asked for.
            data: (/** @type {{ serverTimestamps?: string }} */ options) => (data && { ...data, ...Object.fromEntries(Object.entries(pending ?? {})
                .map(([k, when]) => [k, options?.serverTimestamps === 'estimate' ? stamp(when.getTime()) : null])) }) };
    }

    /** @param {Unit} unit @param {string[]} read the paths a transaction read */
    async #commit(unit, read) {
        unit.state = 'sent';
        try {
            if (unit.ops.length > 500) throw failure('invalid-argument', 'Maximum 500 writes allowed per request');
            if (this.onCommit) await this.onCommit(unit);
            const refused = due(this.#rules.failCommits, unit.kind, [...read, ...unit.ops.map(o => o.path)].map(p => refAt(p).collection));
            if (refused) throw refused.error ?? failure(refused.code ?? 'permission-denied', 'Missing or insufficient permissions.');
            this.#land(unit.ops);
        } catch (err) { unit.state = 'refused'; throw err; }
        unit.state = 'landed';
        this.commits.push(unit);
    }

    /** @param {'batch'|'tx'} kind */
    #writer(kind) {
        /** @type {Unit} */ const unit = { kind, ops: [], state: 'open' };
        this.units.push(unit);
        const hand = (/** @type {Op['op']} */ op, /** @type {Ref} */ ref, /** @type {Data|undefined} */ data = undefined, /** @type {Data|undefined} */ options = undefined) => {
            if (unit.state !== 'open') throw new Error('A write batch can no longer be used after commit() has been called.');
            if (typeof ref?.path !== 'string') throw new Error('fake Firestore: a write was addressed to something doc() did not make');
            refuseUndefined(data ?? {});
            unit.ops.push({ op, collection: ref.collection, id: ref.id, path: ref.path, ...(data && { data }), ...(options && { options }) });
        };
        return { unit,
            set: (/** @type {Ref} */ ref, /** @type {Data} */ data, /** @type {Data} */ options) => hand('set', ref, data, options),
            update: (/** @type {Ref} */ ref, /** @type {Data} */ data) => hand('update', ref, data),
            delete: (/** @type {Ref} */ ref) => hand('delete', ref) };
    }

    #exports() {
        const { collections = Object.values(COLLECTIONS), filters, answers = {} } = this.#options;
        const documents = this.#options.documents ?? collections;
        const db = (/** @type {unknown} */ d) => { if (d !== this.db) throw new Error('fake Firestore: a call was not handed the shared db'); };
        const known = (/** @type {string} */ what, /** @type {string[]} */ list) => { if (!list.includes(what)) throw new Error(`fake Firestore: nothing here asks for "${what}"`); };
        /** @param {Query} q @returns {Promise<Rows>} */
        const answerOf = async q => {
            const given = await due(this.#held, 'getDocs', [q.collection])?.answer;
            return given ?? (answers[q.collection] ? answers[q.collection](q) : matching([...this.col(q.collection)].map(([id, data]) => ({ id, ...data })), q));
        };
        return {
            collection: (/** @type {unknown} */ d, /** @type {string} */ name) => {
                db(d); known(name, collections);
                return /** @type {Query} */ ({ collection: name, wheres: [], order: [], limit: null });
            },
            where: (/** @type {string} */ field, /** @type {string} */ op, /** @type {any} */ value) => {
                if (filters) known(`${field} ${op}`, filters);
                return { where: { field, op, value } };
            },
            orderBy: (/** @type {string} */ field, dir = 'asc') => ({ order: { field, dir } }),
            limit: (/** @type {number} */ n) => ({ limit: n }),
            query: (/** @type {Query} */ q, /** @type {Array<{ where?: Where, order?: Query['order'][0], limit?: number }>} */ ...clauses) => ({ collection: q.collection,
                wheres: [...q.wheres, ...clauses.flatMap(c => c.where ?? [])], order: [...q.order, ...clauses.flatMap(c => c.order ?? [])],
                limit: clauses.find(c => c.limit !== undefined)?.limit ?? q.limit }),
            // `doc(collection)` mints an id, visibly not a real one; `doc(db, name, id)` and `doc(collection, id)` name one.
            doc: (/** @type {any} */ a, /** @type {string} */ b, /** @type {string} */ c) => {
                const [name, id] = a === this.db ? [b, c] : [a?.collection, b ?? `(new-${++this.#minted})`];
                if (typeof name !== 'string' || typeof id !== 'string') throw new Error('fake Firestore: doc() takes a collection, or the db, a collection and an id');
                known(name, documents);
                const ref = refAt(`${name}/${id}`);
                this.issued.push(ref);
                return ref;
            },
            getDocs: async (/** @type {Query} */ q) => {
                this.queries.push(q);
                const failed = due(this.#rules.failReads, 'getDocs', [q.collection]);
                if (failed) throw failed.error ?? failure(failed.code ?? 'unavailable', 'Failed to get documents because the client is offline.');
                const rows = await answerOf(q);
                const cached = due(this.#rules.cacheReads, 'getDocs', [q.collection]);
                const docs = (cached?.empty ? [] : rows).map(({ id, _pending, ...data }) => this.#snapshot(refAt(`${q.collection}/${id}`), data, { pending: _pending }));
                return { docs, size: docs.length, empty: !docs.length, forEach: (/** @type {(d: any) => void} */ fn) => docs.forEach(d => fn(d)),
                    metadata: { fromCache: !!cached || !!rows.fromCache, hasPendingWrites: false } };
            },
            getDoc: async (/** @type {Ref} */ ref) => {
                this.docReads.push(ref);
                const failed = due(this.#rules.failReads, 'getDoc', [ref.collection]);
                if (failed) throw failed.error ?? failure(failed.code ?? 'unavailable', 'Failed to get document because the client is offline.');
                return this.#snapshot(ref, this.col(ref.collection).get(ref.id), { fromCache: !!due(this.#rules.cacheReads, 'getDoc', [ref.collection]) });
            },
            serverTimestamp: () => TIMESTAMP,
            writeBatch: (/** @type {unknown} */ d) => {
                db(d);
                const { unit, ...writer } = this.#writer('batch');
                return { ...writer, commit: async () => {
                    if (unit.state !== 'open') throw new Error('A write batch can no longer be used after commit() has been called.');
                    await this.#commit(unit, []);
                } };
            },
            // A TRANSACTION AS FIRESTORE RUNS ONE: reads first, and when a document it read has changed by its commit the
            // whole function runs again. A fake that ran it once could test a comparison, never the race it exists for.
            runTransaction: async (/** @type {unknown} */ d, /** @type {(tx: any) => Promise<any>} */ fn) => {
                db(d);
                const unreachable = due(this.#rules.failTransactions, 'tx', []);
                if (unreachable) throw unreachable.error ?? failure(unreachable.code ?? 'unavailable', 'Failed to get document because the client is offline.');
                for (let attempt = 0; attempt < 5; attempt++) {
                    const { unit, ...writer } = this.#writer('tx');
                    /** @type {Map<string, number>} */ const readAt = new Map();
                    const version = (/** @type {string} */ path) => this.#versions.get(path) ?? 0;
                    let result;
                    try {
                        result = await fn({ ...writer, get: async (/** @type {Ref} */ ref) => {
                            if (unit.ops.length) throw new Error('Firestore transactions require all reads to be executed before all writes.');
                            this.txReads.push(ref);
                            readAt.set(ref.path, version(ref.path));
                            return this.#snapshot(ref, this.col(ref.collection).get(ref.id));
                        } });   // a refusal thrown inside rejects the whole transaction, as the real one does
                    } catch (err) { unit.state = 'refused'; throw err; }
                    const between = this.betweenReadAndCommit; this.betweenReadAndCommit = null; between?.();
                    if ([...readAt].some(([path, was]) => version(path) !== was)) { unit.state = 'refused'; continue; }   // stale: run it again
                    await this.#commit(unit, [...readAt.keys()]);
                    if (this.landsUnanswered > 0) { this.landsUnanswered--; continue; }   // landed, answer lost: run it again
                    return result;
                }
                throw failure('aborted', 'transaction contention');
            },
            // THE REAL RETRY RULE (claim-retry.js), which is pure: one forced refresh, and the ORIGINAL refusal kept when the
            // refresh fails. With `auth` it asks the page's account as firebase-client.js does. The write gate around it
            // (firebase-client.test.mjs's) is `refuseWrites`.
            writeWithClaimRetry: async (/** @type {() => Promise<unknown>} */ fn) => {
                if (this.refuseWrites) throw this.refuseWrites;
                const { auth } = this.#options;
                return runWithClaimRetry(fn, { retryCode: 'permission-denied', hasUser: () => (auth ? !!auth.currentUser : true),
                    refresh: async () => {
                        if (auth) return auth.currentUser.getIdToken(true);
                        if (this.refreshFails) throw new Error('token refresh failed (network)');
                        this.tokenRefreshes++;
                    } });
            },
            // THIS DEVICE'S OWN QUEUE: what a checked write waits on. A queue that drained LANDS what it held first.
            whenOwnWritesSentFor: async (/** @type {Iterable<Ref>} */ refs) => {
                this.ownWritesAsked.push([...refs]);
                const sent = await (typeof this.ownWritesSent === 'function' ? this.ownWritesSent() : this.ownWritesSent);
                if (sent) this.drain();
                return sent;
            },
            trustedNow: async () => (this.serverNow === undefined ? Date.now() : this.serverNow),
        };
    }
}

/** @param {import('node:test').MockTracker} mock @param {Options} options */
export const fakeFirestore = (mock, options) => new FakeFirestore(mock, options);

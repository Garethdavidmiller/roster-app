// @ts-check
/**
 * link-designer-target-sets-store.js — the Firestore half of the saved staffing sets.
 *
 * Owns reading the shared set collection, and the one write primitive that refuses to land on a version nobody agreed
 * to. Does NOT own what a set IS or who may change it (`link-designer-target-sets.js`, pure), what the picker SAYS
 * (`describeSetList`, same file), or the dialogs (link-designer-generator-targets.js).
 *
 * Every Firebase handle is INJECTED so the transaction's conflict window can be tested in Node:
 * `link-designer-target-sets-store.test.mjs` drives the real decision against a fake Firestore whose `onRead` seam runs
 * a competing writer between the transaction's read and its commit — the window no ordering of real calls can force.
 *
 * ── THE TWO RULES ──────────────────────────────────────────────────────────────────────────────
 *
 * 1. **A read that fails is not an empty collection.** `list()` reports `status`, never an empty array for "we could
 *    not tell": the sets are SHARED, so the collapse told a designer whose connection dropped that colleagues' sets did
 *    not exist — reading as deletion. What the picker then SAYS is `describeSetList`'s.
 *
 * 2. **Consent names a VERSION.** `writeIfUnchanged` lands only on the revision the picker showed. A confirm dialog is
 *    human think-time and a set has two writers (its creator and the admin), so "the version I clicked" and "the
 *    version existing when I confirm" differ; answering only the second silently discards the other's work, and a
 *    deleted set has no bin. Gone-already is not a conflict for a DELETE (the outcome asked for) but is for an
 *    overwrite, which would resurrect a set somebody deleted.
 */

import { targetSetFromDoc, sortTargetSets } from './link-designer-target-sets.js';

/**
 * @param {object} deps every Firebase handle, injected so this module loads in Node
 * @param {any} deps.db
 * @param {any} deps.doc
 * @param {any} deps.getDocs
 * @param {any} deps.runTransaction
 * @param {any} deps.writeWithClaimRetry
 * @param {any} deps.setsCol       the collection reference to read
 * @param {string} deps.collectionPath  the path `doc()` needs to address one set
 */
export function createTargetSetStore({ db, doc, getDocs, runTransaction, writeWithClaimRetry, setsCol, collectionPath }) {
    return {
        /**
         * Every set, or the fact that we could not find out. `fromCache` says the answer came from this
         * device's cache rather than the server.
         * @returns {Promise<{ status: 'ready'|'error', sets: Array<any>, fromCache?: boolean }>}
         */
        async list() {
            try {
                const snap = await getDocs(setsCol);
                /** @type {any[]} */
                const rows = [];
                snap.forEach((/** @type {import('firebase/firestore').QueryDocumentSnapshot} */ d) => {
                    const set = targetSetFromDoc(d.id, d.data());
                    if (set) rows.push(set);   // a corrupt document is skipped whole, never half-loaded
                });
                // AN EMPTY ANSWER FROM THE CACHE IS NOT AN EMPTY COLLECTION (rule 1): a query the SDK cannot take to
                // the server RESOLVES from the local cache, empty in a browser that never read the collection, so the
                // picker said "No staffing setups saved yet" about setups it could not see. A cached list WITH rows is
                // stale at worst and never claims there are none, so it is kept.
                const fromCache = !!snap.metadata?.fromCache;
                if (fromCache && !rows.length) return { status: 'error', sets: [], fromCache };
                return { status: 'ready', sets: sortTargetSets(rows), fromCache };
            } catch (err) {
                // Logged, because a rules refusal and a dropped connection otherwise leave no trace.
                console.error('[Link Designer] Reading the staffing setups failed:', err);
                return { status: 'error', sets: [] };
            }
        },

        /**
         * Write (or delete) a set ONLY if it is still the revision the caller was shown.
         *
         * @param {{id: string, name?: string, updatedAt: any}} set the row the picker showed
         * @param {any|null} payload what to write, or null to DELETE
         * @returns {Promise<boolean>} false when somebody else moved it first — nothing was written
         */
        async writeIfUnchanged(set, payload) {
            const seen = set.updatedAt?.toMillis?.() ?? null;
            let moved = false;
            await writeWithClaimRetry(() => runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
                moved = false;                       // a retried transaction re-decides from scratch
                const ref = doc(db, collectionPath, set.id);
                const snap = await tx.get(ref);
                if (!snap.exists()) { moved = !!payload; return; }
                if ((snap.data()?.updatedAt?.toMillis?.() ?? null) !== seen) { moved = true; return; }
                if (payload) tx.set(ref, payload); else tx.delete(ref);
            }));
            return !moved;
        },
    };
}

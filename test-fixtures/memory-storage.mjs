// @ts-check
/**
 * memory-storage.mjs — a real `Storage` in memory, so a unit test runs the REAL ls.js over it.
 *
 * Tests used to mock ls.js itself, each with its own hand-written copy of what lsGet, lsSet, lsDelVerified,
 * lsGetChecked or lsMove do. A copy can only agree with ls.js on the day it was written: the day ls.js changes a
 * rule (a move that is finished only when the source is gone, a read that tells "absent" from "refused"), every
 * copy goes on testing the old one. Installed here instead, `localStorage` is the one thing faked, and ls.js —
 * the module every page writes through — is the one under test.
 *
 * `store` is the Map behind it, for a test to seed and inspect. Storage that REFUSES is a key in `refuse.read`,
 * `refuse.write` or `refuse.remove` (each throws as Safari's private mode and a full quota do), so ls.js's own
 * failure paths answer, never a stand-in's idea of them. `log` records every call, in order, as [op, key, value].
 */

/** @typedef {{ read: Set<string>, write: Set<string>, remove: Set<string> }} Refusals */

/**
 * A Storage backed by a Map.
 * @returns {{ storage: Storage, store: Map<string, string>, refuse: Refusals, log: Array<[string, string, string?]> }}
 */
export function memoryStorage() {
    /** @type {Map<string, string>} */
    const store = new Map();
    /** @type {Refusals} */
    const refuse = { read: new Set(), write: new Set(), remove: new Set() };
    /** @type {Array<[string, string, string?]>} */
    const log = [];
    const refused = (/** @type {string} */ op, /** @type {string} */ k) => {
        throw Object.assign(new Error(`memory-storage: ${op} of ${k} refused`), { name: 'SecurityError' });
    };
    const storage = /** @type {Storage} */ ({
        get length() { return store.size; },
        key: (/** @type {number} */ i) => [...store.keys()][i] ?? null,
        getItem(/** @type {string} */ k) {
            log.push(['get', k]);
            if (refuse.read.has(k)) refused('read', k);
            return store.has(k) ? /** @type {string} */ (store.get(k)) : null;
        },
        setItem(/** @type {string} */ k, /** @type {unknown} */ v) {   // the browser stringifies whatever it is given
            log.push(['set', k, String(v)]);
            if (refuse.write.has(k)) refused('write', k);
            store.set(k, String(v));
        },
        removeItem(/** @type {string} */ k) {
            log.push(['remove', k]);
            if (refuse.remove.has(k)) refused('remove', k);
            store.delete(k);
        },
        clear() { store.clear(); },
    });
    return { storage, store, refuse, log };
}

/**
 * Install a fresh memory Storage as the global `localStorage`, and return its handles. Call it before the module
 * under test first touches storage; ls.js reads the global at every call, so installing again swaps what it reads.
 */
export function installMemoryStorage() {
    const m = memoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: m.storage, configurable: true, writable: true });
    return m;
}

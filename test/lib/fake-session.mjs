// @ts-check
/**
 * test/lib/fake-session.mjs — ONE PRETEND SIGN-IN (`fakeSession`) AND ONE EMPTY DATABASE (`quietFirebase`) for the unit
 * suites, each shaped by the real module it stands in for.
 *
 * Suites wrote their own stand-ins for session.js and firebase-client.js, and the copies drifted from the modules and
 * from each other: a session lifetime of 30 days, and of 1 millisecond, where the app's is 60 days; an `AUTH_KEY` that
 * is not the app's; an async `clearSession`; a database with `signInAnonymously`, which the app does not export, and a
 * `COLLECTIONS` of two names. Here the export NAMES are read from the module and its constants from its text (neither
 * can be imported: both load Firebase), and a session function is async exactly where the real one is. So a stand-in
 * cannot supply what the app lacks, and an export the app adds is here the same day.
 *
 * BOTH ARE STRICT: what has no answer THROWS when called, naming itself. A module that starts asking session.js
 * something new fails its suite rather than being handed `undefined`, and "this module wrote nothing" stays something
 * a test can fail on, where a no-op took every write in silence. A suite answers for an export by name.
 *
 * Call them before the module under test is imported. A helper here, not a test: the lane runner reads `*.test.mjs`.
 */
import { read } from './source-scan.mjs';
import { esmExports } from '../../scripts/module-exports.mjs';

/**
 * An exported constant's value, worked out from the module's text: a quoted string, a number, or numbers multiplied.
 * One the module only passes on (`export { NAME }`) is read from the module it imports it from.
 * @param {string} file  repository-relative  @param {string} name  @returns {string|number}
 */
function constantOf(file, name) {
    const src = read(file), expr = new RegExp(`^export const ${name}\\s*=\\s*([^;]+);`, 'm').exec(src)?.[1].trim();
    const from = new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\./([\\w.-]+)';`, 'm').exec(src)?.[1];
    if (expr === undefined && from) return constantOf(from, name);
    if (expr && /^'[^'\\]*'$/.test(expr)) return expr.slice(1, -1);
    if (expr && /^\d+(\s*\*\s*\d+)*$/.test(expr)) return expr.split('*').reduce((n, factor) => n * Number(factor), 1);
    throw new Error(`test/lib/fake-session.mjs cannot work out ${name} from ${file}: ${expr ?? 'it is not a constant there'}`);
}

/** What `getSession` hands back: the name alone, the one field anything outside session.js reads.
 *  @typedef {{ name: string, [field: string]: unknown }} SessionRecord */

/**
 * Stand in for session.js. EVERY CALL IS KEPT, in order, in `log`: the export's own name, and its first argument where
 * that is a plain value (`ensureNamedSession:A. Member`, `resolveSession:false`, `clearSession`) — all but `getSession`,
 * which is asked constantly and changes nothing.
 * @param {import('node:test').MockTracker} mock  the suite's own, from `node:test`
 * @param {object} [options]
 * @param {string|null} [options.name]  who is signed in at the start and after `reset()` (default: nobody)
 * @param {boolean|'held'} [options.ready]  what `sessionReady` settles to (default true: a live Firebase session).
 *   'held' keeps it waiting until the suite calls `ready()`, which then answers in the same tick
 * @param {Record<string, unknown>} [options.answers]  by export name: a value, or a function given the call's arguments
 * @param {string[]} [options.log]  record into this array: one shared with a suite's other stand-ins, where the
 *   ORDER across them is the assertion
 */
export function fakeSession(mock, { name = null, ready = true, answers = {}, log = [] } = {}) {
    const src = read('session.js');
    /** Each function session.js exports, and whether it is async there. @type {Map<string, boolean>} */
    const fns = new Map();
    /** @type {Record<string, unknown>} */ const namedExports = {};
    for (const exported of esmExports(src)) {
        const fn = new RegExp(`^export (async )?function ${exported}\\b`, 'm').exec(src);
        if (fn) fns.set(exported, !!fn[1]);
        else if (exported !== 'sessionReady') namedExports[exported] = constantOf('session.js', exported);
    }
    /** @type {Array<(ok: boolean) => unknown>} */ const waiting = [];
    const held = { then(/** @type {(ok: boolean) => unknown} */ cb) { waiting.push(cb); return held; } };
    namedExports.sessionReady = ready === 'held' ? held : Promise.resolve(ready);

    const who = {
        log,
        /** What `getSession` answers, or null for nobody. Set it directly for a record of another shape. */
        session: /** @type {SessionRecord|null} */ (name ? { name } : null),
        sessionReady: namedExports.sessionReady,
        waiting,                                                    // what is waiting on a held `sessionReady`
        established: /** @type {Promise<unknown>|null} */ (null),   // the promise the last `ensureNamedSession` handed back
        resolvedWith: /** @type {unknown} */ (null),                // what `resolveSession` was last given
        /** Sign somebody in (with null, nobody) as the suite's own arrangement: not logged. @param {string|null} member */
        signInAs(member) { who.session = member ? { name: member } : null; },
        signOut() { who.session = null; },
        /** Settle a held `sessionReady`: everything waiting on it runs now. @param {boolean} [ok] */
        ready(ok = true) { waiting.splice(0).forEach(cb => cb(ok)); },
        /** Answer for one of session.js's functions, until `reset()`. @param {string} fn @param {unknown} value */
        answer(fn, value) { mustExport(fn); now[fn] = value; },
        /** Back to how the suite built it, IN PLACE: the modules under test hold these same exports for good. */
        reset() {
            log.length = 0; waiting.length = 0;
            for (const fn of Object.keys(now)) delete now[fn];
            Object.assign(now, own, answers);
            Object.assign(who, { session: name ? { name } : null, established: null, resolvedWith: null });
        },
    };
    /** What the fake does or answers of its own: the effect a page relies on, or "nothing to report". @type {Record<string, unknown>} */
    const own = {
        getSession: () => who.session,
        saveSession: (/** @type {string} */ member) => { who.signInAs(member); return true; },
        clearSession: () => { who.signOut(); },
        ensureNamedSession: true,
        resolveSession: (/** @type {unknown} */ result) => { who.resolvedWith = result; },
        getFirebaseAuthError: undefined, reconcileExpiredIdentity: undefined, releasePushForEndingHold: undefined, refreshClaimsIfStale: undefined,
    };
    /** The answers in force. @type {Record<string, unknown>} */ const now = { ...own, ...answers };
    const mustExport = (/** @type {string} */ fn) => { if (!fns.has(fn)) throw new Error(`test/lib/fake-session.mjs: session.js exports no function ${fn}`); };
    Object.keys(now).forEach(mustExport);

    for (const [fn, isAsync] of fns) {
        namedExports[fn] = (/** @type {unknown[]} */ ...args) => {
            if (fn !== 'getSession') log.push(['string', 'number', 'boolean'].includes(typeof args[0]) ? `${fn}:${args[0]}` : fn);
            // Thrown at the call even where the real function is async: a caller's `.catch()` must not swallow it.
            if (!(fn in now)) throw new Error(`session.js's ${fn} was called, and the fake session has no answer for it: fakeSession(mock, { answers: { ${fn}: … } })`);
            const answer = () => { const a = now[fn]; return typeof a === 'function' ? a(...args) : a; };
            if (!isAsync) return answer();
            const promise = new Promise(resolve => resolve(answer()));   // an answer that throws is a rejection, as an async function's is
            if (fn === 'ensureNamedSession') who.established = promise;
            return promise;
        };
    }
    mock.module(new URL('../../session.js', import.meta.url).href, { namedExports });
    return who;
}

/**
 * Stand in for firebase-client.js with A DATABASE THAT HOLDS NOTHING, for a suite whose modules must merely load: a
 * query is built, a read finds nothing, a listener is never called, nobody is signed in. EVERYTHING ELSE THROWS when
 * called, a write above all. A caller's own `catch` can swallow that throw, so each refused call is kept in `refused`.
 * @param {import('node:test').MockTracker} mock  the suite's own, from `node:test`
 * @param {object} [options]
 * @param {Record<string, unknown>} [options.answers]  by export name, what the suite supplies in its place: the only
 *   way a write is accepted
 * @returns {{ refused: string[] }}  in order
 */
export function quietFirebase(mock, { answers = {} } = {}) {
    const src = read('firebase-client.js'), names = esmExports(src);
    const COLLECTIONS = Object.fromEntries([.../^export const COLLECTIONS = \{([^}]*)\}/m.exec(src)?.[1].matchAll(/(\w+):\s*'([^']*)'/g) ?? []]
        .map(([, key, value]) => [key, value]));
    if (!Object.keys(COLLECTIONS).length) throw new Error('test/lib/fake-session.mjs: COLLECTIONS could not be read from firebase-client.js');
    /** @type {string[]} */ const refused = [];
    const built = () => ({}), unsubscribe = () => () => {};
    /** What may be asked of a database with nothing in it, and what the suite answers for. @type {Record<string, unknown>} */
    const supplied = {
        db: {}, COLLECTIONS, auth: { currentUser: null },
        authBootstrap: Promise.resolve({ user: null, persistence: 'none' }), authReady: Promise.resolve('none'),
        collection: built, query: built, where: built, orderBy: built, limit: built, doc: built,
        getDocs: async () => ({ docs: [], empty: true, size: 0, forEach() {}, metadata: { fromCache: false } }),
        getDoc: async () => ({ exists: () => false, data: () => undefined }),
        onSnapshot: unsubscribe, onAuthStateChanged: unsubscribe,
        ...answers,
    };
    for (const name of Object.keys(supplied)) {
        if (!names.includes(name)) throw new Error(`test/lib/fake-session.mjs: firebase-client.js exports no ${name}`);
    }
    const namedExports = Object.fromEntries(names.map(name => [name, name in supplied ? supplied[name] : () => {
        refused.push(name);
        throw new Error(`firebase-client.js's ${name} was called on the quiet database, which refuses it (a write, or a read it has no empty answer for). If the suite means it to happen: quietFirebase(mock, { answers: { ${name}: … } })`);
    }]));
    mock.module(new URL('../../firebase-client.js', import.meta.url).href, { namedExports });
    return { refused };
}

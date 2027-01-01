// @lane functions
/**
 * auth-endpoints.test.mjs — the ACCOUNT-AND-CREDENTIAL handlers, driven for real.
 * Run: node scripts/run-tests.mjs test/auth-endpoints.test.mjs   (part of `npm run test:functions`)
 *
 * The rules these handlers ask are well tested on their own; this file holds that each handler ASKS them, in the right
 * order, of the right person. By what a wrong answer costs:
 *  · `requestPasswordReset` is public, as `redeemRecoveryCode` is, and its notice the one push that must never be a broadcast:
 *    "N. Surname is locked out" sent to fifty staff is a leak (.claude/rules/notifications.md).
 *  · `resetMemberPassword` rewrites a credential and can sign somebody out everywhere. "Refuses with 403" looks the
 *    same as "resets, then returns 403" unless a test reads what was written.
 *  · `setupRosterAuth` stamps the tiers every Firestore rule trusts, from the SERVER's roster, never the request body.
 *  · `getSignInStats` and `getAccountSetupGaps` are reads, here for the wiring their pure tests cannot see.
 *
 * Every test drives the REAL handler against a fake Firestore, a fake Auth and a recording push transport, and every
 * fake RECORDS: a harness that throws the payload away cannot see the defect it exists for. `rosterJson` stubs
 * roster-members.json before the module loads; `tokenRevoked` is a token that verifies by signature alone.
 *
 * A GUARD SHARED BY SEVERAL ENDPOINTS IS ASKED OF EACH. One tested through a single caller reads, from here, exactly
 * like coverage, and three such guards could once be deleted with every lane green.
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { withInventedOnRoster } from '../test-fixtures/invented-members.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);

// HOW MANY ACCOUNTS Set up accounts must process — DERIVED from the server's roster, never a count written down. `>=
// 50` held only while the roster had exactly 50: the next leaver would have turned the Functions lane red with
// nothing wrong (test audit, 7 Nov 2026). Equality, not `>=`, so a run that skips somebody still fails.
const expectedAccounts = () => {
    const { resolveRosterAuthConfig } = require('./functions/account-rules.js');
    const n = resolveRosterAuthConfig(SERVER_ROSTER).processMembers.length;
    assert.ok(n > 0, 'the server roster names somebody');
    return n;
};
// REAL time, not a pinned instant: the module measures its throttle and coalescing windows against `Date.now()`, so a
// fixed-day fixture would sit outside every window and the throttled case would test the un-throttled path.
const NOW = Date.now();

const ADMIN    = 'G. Miller';
// INVENTED colleagues (test-fixtures/invented-members.mjs), on the server roster every build reads (SERVER_ROSTER):
// no colleague is named here, and a leaver breaks nothing.
const MEMBER   = 'L. Spexample';        // on the roster, and not the admin
const MEMBER2  = 'A. Haexample';        // a SECOND ordinary member, for the coalescing cases
const MANAGER  = 'D. Waexample';        // roles.manager
const COVER    = 'C. Exampleton';       // roles.admin: a SECOND admin, whoever the real list holds today
/** The server's roster-members.json with the colleagues above added: what `build` serves unless a test brings its own. */
const SERVER_ROSTER = withInventedOnRoster(JSON.parse(readFileSync(new URL('functions/roster-members.json', REPO_ROOT_URL), 'utf8')),
    { cea: [MEMBER, MEMBER2], manager: [MANAGER], admin: [COVER] });
const ADMIN_UID = 'uid_admin_gm';
/** The push key pair every build hands the endpoints, so a test can ask WHICH keys a send was set up with. */
const VAPID_SECRET = { value: () => 'private' };
const VAPID_PUBLIC = 'public';
/** What index.js hands buildAuthEndpoints, less the answer floor. */
const ENDPOINT_DEPS = {
    VAPID_PRIVATE_KEY: VAPID_SECRET,
    VAPID_PUBLIC_KEY: VAPID_PUBLIC,
    STAFF_SITE_URL: 'https://myb-roster.web.app',
    ADMIN_FUNCTION_ORIGINS: ['https://myb-roster.web.app'],
};
const emailFor = (n) => `${n[0].toLowerCase()}.${n.split('. ')[1].toLowerCase()}@myb-roster.local`;
const uidFor   = (n) => `uid_${n.replace(/\W/g, '')}`;

// The Firestore sentinel the fake understands. A real serverTimestamp() resolves to a readable Timestamp on the way
// in; stored raw, every later read would find it unreadable, the coalescing check would fail OPEN, and the
// suppression tests below would pass for the wrong reason.
const SERVER_TS = Symbol('serverTimestamp');
// FROZEN at the write, as Firestore's commit time is. A LIVE `{ toMillis: () => Date.now() }` read 1 ms in the FUTURE
// whenever the millisecond ticked between the endpoint taking `now` and reading the stamp — which shouldNotifyAdmin
// rightly ignores as clock skew — so "coalesces the next member" failed on a busy runner (PR #1747's CI, 11 Nov
// 2026).
const resolveTs = (v) => { if (v !== SERVER_TS) return v; const at = Date.now(); return { toMillis: () => at }; };
// FieldValue.delete(): the field goes, as in Firestore — kept as a value it would read as "present".
const FIELD_DELETE = Symbol('delete');

/**
 * A Firestore fake with what these endpoints touch: per-collection docs, a transaction, and a
 * field-projected select(). Every write is kept, so a test can ask what was actually stored.
 */
function makeDb(seed = {}) {
    /** @type {Map<string, Map<string, any>>} collection → (docId → data) */
    const cols = new Map();
    const col = (name) => {
        if (!cols.has(name)) cols.set(name, new Map());
        return cols.get(name);
    };
    for (const [c, docs] of Object.entries(seed)) {
        for (const [id, data] of Object.entries(docs)) col(c).set(id, { ...data });
    }
    // A version per document and per collection, bumped on every write: what a transaction's commit
    // checks its reads against.
    const versions = new Map();
    const version = (k) => versions.get(k) || 0;
    const bump = (name, id) => { for (const k of [`${name}/${id}`, name]) versions.set(k, version(k) + 1); };
    // A set() WITHOUT `{ merge: true }` REPLACES the document, as Firestore's does. A fake that merged every write
    // let both `{ merge: true }`s these endpoints depend on be deleted with the suite green: the request row's count
    // would restart at 1, and a reset's stamp would wipe the rest of the member's passwordStatus record (test audit,
    // 22 Dec 2026).
    const merge = (name, id, data, { replace = false } = {}) => {
        const store = col(name);
        const prev = replace ? {} : (store.get(id) || {});
        const next = { ...prev };
        for (const [k, v] of Object.entries(data)) {
            if (v === FIELD_DELETE) { delete next[k]; continue; }
            next[k] = (v && typeof v === 'object' && v.inc)
                ? (Number(prev[k]) || 0) + v.inc
                : resolveTs(v);
        }
        store.set(id, next);
        bump(name, id);
    };
    // A snapshot holds what was there WHEN it was read; a write replaces the stored object, never edits it.
    const snapOf = (name, id) => {
        const d = col(name).get(id);
        return { id, exists: d !== undefined, data: () => d || {}, get: (field) => (d || {})[field] };
    };
    // `select(...)` answers with ONLY the fields asked for, as Firestore's does. This one handed back whole
    // documents, so the endpoints could stop asking for a field they decide on — the claim that keeps a burst to
    // one push, the owner that leaves the admin's own phone out of the count — with every test green.
    const querySnap = (name, fields) => ({ size: col(name).size, docs: [...col(name).keys()].map((id) => {
        const { data } = snapOf(name, id);
        const kept = Object.fromEntries(Object.entries(data()).filter(([k]) => fields.includes(k)));
        return { id, exists: true, data: () => kept, get: (field) => kept[field] };
    }) });
    const notFound = () => { const e = new Error('NOT_FOUND'); e.code = 5; return e; };
    // A write answers with its time, as Firestore's WriteResult does: the document's version after it.
    const writeTimeOf = (name, id) => ({ _v: version(`${name}/${id}`) });
    const db = {
        collection(name) {
            return {
                doc: (id) => ({ id, _col: name,
                    get: async () => snapOf(name, id),
                    set: async (data, opts) => { merge(name, id, data, { replace: !(opts && opts.merge) }); return { writeTime: writeTimeOf(name, id) }; },
                    // Firestore's update() refuses a document that is not there (NOT_FOUND) — the
                    // property a late write relies on to not re-create a row somebody cleared — and,
                    // given a `lastUpdateTime`, one written since that time (FAILED_PRECONDITION, 9).
                    update: async (data, precondition) => {
                        if (!col(name).has(id)) throw notFound();
                        if (precondition && precondition.lastUpdateTime
                            && precondition.lastUpdateTime._v !== version(`${name}/${id}`)) {
                            throw Object.assign(new Error('FAILED_PRECONDITION'), { code: 9 });
                        }
                        merge(name, id, data);
                        return { writeTime: writeTimeOf(name, id) };
                    },
                    delete: async () => { db._delete(name, id); } }),
                select: (...fields) => ({ _query: name, _fields: fields, get: async () => querySnap(name, fields) }),
            };
        },
        // OPTIMISTIC, as a real transaction is: reads made THROUGH it are remembered with the version they saw,
        // writes wait for the commit, and a commit whose reads have changed runs the callback again (five attempts,
        // then ABORTED). A read that bypasses the transaction is not protected, as in Firestore, which is what lets a
        // test catch one.
        async runTransaction(fn, opts) {
            for (let attempt = 0; attempt < (opts?.maxAttempts ?? 5); attempt++) {
                const reads = new Map();
                /** @type {Array<{ ref: any, data: any, update: boolean, replace?: boolean }>} */
                const writes = [];
                const result = await fn({
                    get: async (ref) => {
                        const k = ref._query || `${ref._col}/${ref.id}`;
                        reads.set(k, version(k));
                        return ref._query ? querySnap(ref._query, ref._fields) : snapOf(ref._col, ref.id);
                    },
                    set: (ref, data, opts) => { writes.push({ ref, data, update: false, replace: !(opts && opts.merge) }); },
                    update: (ref, data) => { writes.push({ ref, data, update: true }); },
                });
                if ([...reads].some(([k, v]) => version(k) !== v)) continue;
                if (writes.some((w) => w.update && !col(w.ref._col).has(w.ref.id))) throw notFound();
                for (const w of writes) merge(w.ref._col, w.ref.id, w.data, { replace: !!w.replace });
                return result;
            }
            throw Object.assign(new Error('ABORTED'), { code: 10 });
        },
        _dump: (name) => Object.fromEntries(col(name)),
        /** A write from somewhere else — a member's own device, say — that no wrapper records. */
        _write: (name, id, data) => merge(name, id, data),
        /** Another request's write landing on a collection somebody has read: its version moves. */
        _bump: (name) => versions.set(name, version(name) + 1),
        /** What the admin's Operations card does when a reset is done: the row goes. */
        _delete: (name, id) => { col(name).delete(id); bump(name, id); },
    };
    return db;
}

/**
 * Build the endpoints against a fake world. Both fakes go into `require.cache` BEFORE auth-endpoints.js is required:
 * the module destructures `sendTargetedPush` at load, so patching the export afterwards would leave the handler
 * holding the real function and this suite passing while testing nothing.
 *
 * @param {object}  o
 * @param {boolean} o.adminResolves  can the admin NAME be resolved to a uid at all
 * @param {object}  o.adminAccount   the admin's account record when it resolves (merged over its uid)
 * @param {number}  o.pushAccepts    how many subscriptions accept each targeted push (0 = nobody)
 * @param {number}  o.claimTxFail    the error code the reset request's CLAIM transaction (its second)
 *                                  rejects with — ABORTED (10), NOT_FOUND (5), or anything else
 * @param {number}  o.claimConflicts how many CLAIM attempts in a row find another request's write
 *                                  landing on the rows they read, so the transaction has to run again
 * @param {number}  o.recordTxFail   the error code the reset request's OWN transaction (its first) rejects
 *                                  with: the row could not be written at all
 * @param {boolean} o.vapidFail      the push keys will not load: `setupWebPush` throws
 * @param {boolean} o.pushHangs      the push service never answers — the case the reset request's
 *                                  10-second limit exists for
 * @param {boolean} o.pushTimesOut   the push service never answers, and the send gives up at its own `timeoutMs`,
 *                                  accepted by nobody, as the real transport's does
 * @param {object}  o.seed           starting Firestore contents, by collection
 * @param {object}  o.authFail       force one Auth call to throw, e.g. { setCustomUserClaims: 'boom' };
 *                                  `getUserByEmail` and `createUser` take the ONE address that fails, `noAccount` the one with none
 * @param {object}  o.token          what verifyIdToken resolves to (null → it throws, i.e. no token)
 * @param {boolean} o.tokenRevoked  the admin's access has been pulled but their cached token is
 *                                  still inside its hour. It verifies perfectly by SIGNATURE and
 *                                  fails only when the handler asks for the revocation check —
 *                                  which is the whole property, and is invisible to a fake that
 *                                  simply refuses the token
 * @param {object}  o.rosterJson     stand in for functions/roster-members.json, to reach the two
 *                                  server-config refusals (`empty-admin`, `missing-active-members`).
 *                                  The module requires it at LOAD time, so the stub has to enter
 *                                  require.cache before auth-endpoints.js does
 * @param {object[]} o.existingUsers accounts that already exist, for listUsers / already-exists
 * @param {number}  o.usersPerPage   how many accounts one listUsers page returns. The real SDK caps a
 *                                  page at 1000 and hands back a pageToken; the roster is ~50, so a
 *                                  handler that read only page one would pass every test that did not
 *                                  set this, and undercount the moment the project outgrew a page
 */
function build({
    adminResolves = true,
    // What the admin's account looks like when it does resolve: enabled and carrying the `admin`
    // claim, as Set up accounts stamps it. A test of the strict recipient rule overrides it.
    adminAccount = { customClaims: { admin: true, name: ADMIN, member: ADMIN } },
    pushAccepts = 1,
    pushFail = null,
    pushHangs = false,
    pushTimesOut = false,
    pushDeferred = false,
    claimTxFail = null,
    recordTxFail = null,
    claimConflicts = 0,
    vapidFail = false,
    seed = {},
    authFail = {},
    token = { admin: true, name: ADMIN, member: ADMIN },
    tokenRevoked = false,
    rosterJson = null,
    existingUsers = null,
    usersPerPage = Infinity,
    releaseFail = null,
    stampFail = null,
    // A refused reset's stamp cannot be put back (sign-in audit E1).
    restoreFail = null,
    // Runs as the password is written, before any injected failure: another device's write landing
    // between the stamp and its restore. Given the db.
    onPasswordWrite = null,
    codeSaveFail = null,   // every write to `recoveryCodes` outside a transaction throws
    // The reset request's answer floor, and the code refusals' (functions-core-4). 0 keeps this suite fast; `null` builds the
    // endpoint exactly as index.js does, with production's floor.
    answerFloorMs = 0,
} = {}) {
    const sends = [];
    /** Every `setupWebPush` call's arguments: which key pair a send was set up with, if any. */
    const keySetups = [];
    /** Every `releasePushForOwner` call — the leaver's push records leaving with the account (H4). */
    const released = [];
    /** How many Auth calls had been made at each release, so a test can ask what came first. */
    const releasedAt = [];
    /** Every Auth MUTATION, in order. The point of recording rather than counting: a test asking
     *  "did a refused call still reset the password?" needs the payload, not a tally. */
    const authOps = [];
    const fnDir = new URL('./functions/', REPO_ROOT_URL).pathname;
    const authPath  = require.resolve('firebase-admin/auth', { paths: [fnDir] });
    const firePath  = require.resolve('firebase-admin/firestore', { paths: [fnDir] });
    const pushPath  = require.resolve('./functions/push.js');
    const db = makeDb(seed);
    if (claimTxFail !== null) {
        const plainTx = db.runTransaction.bind(db);
        let n = 0;
        db.runTransaction = (fn, opts) => (++n === 2
            ? Promise.reject(Object.assign(new Error('claim transaction failed'), { code: claimTxFail }))
            : plainTx(fn, opts));
    }
    if (recordTxFail !== null) {
        const plainTx = db.runTransaction.bind(db);
        let n = 0;
        db.runTransaction = (fn, opts) => (++n === 1
            ? Promise.reject(Object.assign(new Error('record transaction failed'), { code: recordTxFail }))
            : plainTx(fn, opts));
    }
    if (claimConflicts > 0) {
        const plainTx = db.runTransaction.bind(db);
        db.runTransaction = (fn, opts) => plainTx(async (tx) => {
            let readRows = false;
            const result = await fn({ ...tx, get: (ref) => { if (ref._query) readRows = true; return tx.get(ref); } });
            if (readRows && claimConflicts > 0) { claimConflicts--; db._bump('resetRequests'); }
            return result;
        }, opts);
    }
    const users = new Map((existingUsers || []).map((u) => [u.email, u]));
    // Every passwordStatus write — the resetAt stamp — with `at`: how many Auth calls had been made
    // when it was attempted. That is what puts the stamp and the credential change on ONE timeline,
    // so a test can ask which came first (functions-core-2). `stampFail` makes the write refuse.
    const stamps = [];
    /** Every passwordStatus update — only a refused reset putting its stamp back makes one. */
    const restores = [];
    const plainCollection = db.collection.bind(db);
    db.collection = (name) => {
        const c = plainCollection(name);
        if (name === 'recoveryCodes' && codeSaveFail) return { ...c, doc: (id) => ({ ...c.doc(id), set: async () => { throw new Error(codeSaveFail); } }) };
        if (name !== 'passwordStatus') return c;
        return { ...c, doc: (id) => {
            const d = c.doc(id);
            return { ...d, set: async (data, opts) => {
                stamps.push({ member: id, at: authOps.length });
                if (stampFail) throw new Error(stampFail);
                return d.set(data, opts);
            }, update: async (data, precondition) => {
                restores.push({ member: id, data, precondition });
                if (restoreFail) throw new Error(restoreFail);
                return d.update(data, precondition);
            } };
        } };
    };

    const firestore = () => db;
    firestore.FieldValue = { serverTimestamp: () => SERVER_TS, increment: (n) => ({ inc: n }), delete: () => FIELD_DELETE };
    const notFound = () => { const e = new Error('nope'); e.code = 'auth/user-not-found'; throw e; };
    const auth = {
        verifyIdToken: async (bearer, checkRevoked) => {
            authOps.push({ op: 'verifyIdToken', bearer, checkRevoked });
            if (!token) throw new Error('no token');
            // Modelled on the real SDK: a revoked token is still a VALID token, failing only when the second argument
            // asks. A handler that dropped the flag would be served an admin whose access was pulled an hour ago —
            // and a fake that simply refused the token could never show that.
            if (tokenRevoked && checkRevoked) {
                const e = new Error('revoked'); e.code = 'auth/id-token-revoked'; throw e;
            }
            // Every token says its account's address, as a real one does, so a refusal is never for want of it.
            return { ...(token.name ? { email: emailFor(token.name) } : {}), ...token };
        },
        getUserByEmail: async (email) => {
            if (authFail.noAccount === email) return notFound();
            if (authFail.getUserByEmail === email) { const e = new Error('unavailable'); e.code = 'auth/internal-error'; throw e; }
            if (users.has(email)) return users.get(email);
            if (email === emailFor(ADMIN)) {
                if (!adminResolves) return notFound();
                return { uid: ADMIN_UID, email, ...adminAccount };
            }
            // Any other roster member resolves — these endpoints only ever ask about names they
            // have already checked against the server-owned list.
            const known = /@myb-roster\.local$/.test(email);
            // A roster account this server has stamped — the ordinary case. An account it NEVER
            // stamped is set up per test through `existingUsers`.
            return known ? { uid: `uid_${email.split('@')[0]}`, email, customClaims: { stamped: true } } : notFound();
        },
        // Set up accounts asks this before it creates (sign-in audit E3). It reads ONLY the accounts that
        // exist in this fake world — the same map createUser fills — never getUserByEmail's fallback, so
        // a test's "nobody has an account yet" is what the endpoint sees.
        getUsers: async (identifiers) => {
            if (authFail.getUsers) throw new Error(authFail.getUsers);
            if (identifiers.some((i) => i.email === authFail.notYetListed)) return { users: [], notFound: identifiers };
            return { users: identifiers.filter((i) => users.has(i.email)).map((i) => users.get(i.email)),
                notFound: identifiers.filter((i) => !users.has(i.email)) };
        },
        createUser: async ({ email, password, displayName }) => {
            authOps.push({ op: 'createUser', email, password, displayName });
            if (authFail.createUser === email) { const e = new Error('unavailable'); e.code = 'auth/internal-error'; throw e; }
            if (users.has(email)) { const e = new Error('exists'); e.code = 'auth/email-already-exists'; throw e; }
            const u = { uid: uidFor(displayName || email), email };
            users.set(email, u);
            return u;
        },
        updateUser: async (uid, patch) => {
            authOps.push({ op: 'updateUser', uid, patch });
            if (onPasswordWrite && patch && 'password' in patch) await onPasswordWrite(db);
            if (authFail.enable && patch && patch.disabled === false) throw new Error(authFail.enable);
            // `updateUserCode` gives the failure an Auth code, as the SDK's errors carry one.
            if (authFail.updateUser) throw Object.assign(new Error(authFail.updateUser), authFail.updateUserCode ? { code: authFail.updateUserCode } : {});
            return { uid, ...patch };
        },
        revokeRefreshTokens: async (uid) => {
            authOps.push({ op: 'revokeRefreshTokens', uid });
            if (authFail.revokeRefreshTokens) throw new Error(authFail.revokeRefreshTokens);
        },
        setCustomUserClaims: async (uid, claims) => {
            authOps.push({ op: 'setCustomUserClaims', uid, claims });
            if (authFail.setCustomUserClaims) throw new Error(authFail.setCustomUserClaims);
            // A TRANSIENT failure: the next N stamps fail, then they succeed.
            if (authFail.setCustomUserClaimsTimes > 0) { authFail.setCustomUserClaimsTimes--; throw new Error('transient'); }
        },
        listUsers: async (max, pageToken) => {
            // Paged the way the SDK pages: an opaque token for the next start, none on the last page.
            // Recorded, so a test can tell "read every page" from "read the first and stopped".
            authOps.push({ op: 'listUsers', max, pageToken });
            if (authFail.listUsers) throw new Error(authFail.listUsers);
            const all = [...users.values()];
            const start = pageToken ? Number(pageToken) : 0;
            const size = Math.min(max ?? Infinity, usersPerPage);
            const next = start + size < all.length ? String(start + size) : undefined;
            return { users: all.slice(start, start + size), pageToken: next };
        },
    };
    // Injected at the MODULAR entry points the handlers require since firebase-admin v14: the old `firebase-admin`
    // root export no longer carries `auth`/`firestore`, so a fake installed there would be loaded by nobody and every
    // assertion below would run against the real SDK.
    const stub = (p, exports) => { require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
    stub(authPath, { getAuth: () => auth });
    stub(firePath, { getFirestore: () => db, FieldValue: firestore.FieldValue, Timestamp: { fromMillis: (ms) => ({ toMillis: () => ms }) } });
    /** The `pushDeferred` sends still waiting: the push service answers only when the test says so. */
    const held = [];
    require.cache[pushPath]  = { id: pushPath, filename: pushPath, loaded: true, exports: {
        setupWebPush: (...keys) => { keySetups.push(keys); if (vapidFail) throw new Error('VAPID private key will not load'); },
        sendTargetedPush: async (payload, uids, tag, opts) => {
            sends.push({ payload, uids, tag, opts });
            // Injectable failure, the seam `authFail` gives the Auth calls: the reset endpoint treats a push failure
            // as a reportable stage rather than a failed reset, a branch a fake that can only succeed never reaches.
            if (pushFail) throw new Error(pushFail);
            if (pushHangs) return new Promise(() => {});
            if (pushTimesOut) return new Promise((resolve) => { setTimeout(() => resolve(0), opts.timeoutMs); });
            if (pushDeferred) return new Promise((resolve) => { held.push(resolve); });
            // The REAL sendTargetedPush returns how many subscriptions accepted the message, and the reset endpoint
            // acts on that number: a fake returning undefined would make every "did it record that the admin was
            // reached?" assertion vacuous.
            return pushAccepts;
        },
        // Present so a handler that reached for the broadcast would RUN and be caught by an
        // assertion, rather than throwing an import error that reads like a broken test.
        fanOutPush: async (payload) => { sends.push({ payload, uids: 'EVERYONE' }); return 0; },
        releasePushForOwner: async (uid) => {
            released.push(uid);
            releasedAt.push(authOps.length);   // on the Auth timeline, as the stamps are
            if (releaseFail) throw new Error(releaseFail);
            return 1;
        },
    } };
    // The server-owned roster: SERVER_ROSTER (the real one with the suite's invented colleagues), or a test's own —
    // a BROKEN one, say. The cache entry is always cleared first, so one test's config cannot leak into the next build.
    const rosterPath = require.resolve('./functions/roster-members.json');
    delete require.cache[rosterPath];
    stub(rosterPath, rosterJson ?? SERVER_ROSTER);
    // reset-request.js too: it holds requestPasswordReset and destructures the same transport at load, so a copy
    // cached by an earlier build would send through that build's fakes.
    delete require.cache[require.resolve('./functions/reset-request.js')];
    delete require.cache[require.resolve('./functions/recovery-codes.js')];
    delete require.cache[require.resolve('./functions/auth-endpoints.js')];
    const { buildAuthEndpoints } = require('./functions/auth-endpoints.js');
    const eps = buildAuthEndpoints({
        ...ENDPOINT_DEPS,
        ...(answerFloorMs === null ? {} : { resetRequestAnswerFloorMs: answerFloorMs, recoveryRefusalFloorMs: answerFloorMs }),
    });
    return { eps, sends, keySetups, db, authOps, users, released, releasedAt, stamps, restores,
        /** Every held send answers, each accepted by `n` subscriptions. */
        acceptPush: (n) => { for (const resolve of held.splice(0)) resolve(n); } };
}

function makeRes() {
    const out = { code: 200, body: null, headers: /** @type {Record<string, string>} */ ({}) };
    const res = new EventEmitter();
    let done = false;
    Object.assign(res, {
        status(c) { out.code = c; return res; },
        json(b) { out.body = b; res.end(); return res; },
        send(b) { out.body = b; res.end(); return res; },
        setHeader() { return res; }, getHeader() { return undefined; }, removeHeader() { return res; },
        set(k, v) { out.headers[k] = v; return res; }, vary() { return res; }, writeHead(c) { out.code = c; return res; },
        end() { if (!done) { done = true; process.nextTick(() => res.emit('finish')); } return res; },
    });
    return { res, out };
}

const reqWith = (body, headers = {}) => ({
    method: 'POST',
    headers: { origin: 'https://myb-roster.web.app', ...headers },
    body,
    url: '/', path: '/', query: {},
    get(h) { return this.headers[String(h).toLowerCase()]; },
    header(h) { return this.get(h); },
});
const reqFor = (member) => reqWith({ member });
const asAdmin = (body) => reqWith(body, { authorization: 'Bearer tok' });
/** The same bearer, on the two endpoints that are pure GET reads. */
const getAsAdmin = () => ({ ...reqWith(undefined, { authorization: 'Bearer tok' }), method: 'GET' });
/** Anything that would CHANGE an account. verifyIdToken is a read and is expected everywhere. */
const AUTH_MUTATIONS = ['createUser', 'updateUser', 'setCustomUserClaims', 'revokeRefreshTokens'];

/** Run one endpoint and give back its status + body. */
async function call(ep, req) {
    const { res, out } = makeRes();
    await ep(req, res);
    return out;
}

describe('the reset request tells the ADMIN, and only the admin', () => {
    // @guards reset-request-names-asker, reset-request-uids
    test('the push is addressed to the admin uid — never to everyone', async () => {
        const { eps, sends, keySetups, authOps, stamps, db } = build();
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));

        assert.equal(out.code, 200);
        assert.equal(sends.length, 1, 'exactly one push');
        assert.deepEqual(sends[0].uids, [ADMIN_UID], 'the resolved admin uid, and nothing else');
        // The body names the member who asked — which is precisely why it must not be broadcast.
        assert.match(String(sends[0].payload.body), new RegExp(MEMBER));
        // WHAT IS SENT AND WRITTEN, WHOLE (test audit, 22 Dec 2026). Sent as the password-reset feature (the
        // member's own notice, with its tag), opening another page, set up with the wrong key, or with the
        // row missing the name and the time the throttle reads — each left every test in the lane green.
        assert.deepEqual(sends[0].payload, { title: '🙋 Reset requests — 1 waiting', body: `${MEMBER} asked for a password reset.`,
            tag: 'reset-request', url: 'https://myb-roster.web.app/operations.html#reset-requests' });
        assert.deepEqual(keySetups, [[VAPID_SECRET, VAPID_PUBLIC]], 'the push keys are set up with this project\'s pair');
        const { requestedAt, notifiedAt, ...row } = db._dump('resetRequests')[MEMBER];
        assert.deepEqual(row, { memberName: MEMBER, count: 1, provisioned: true, disabled: false },
            'the row holds the roster name, a count and the account\'s state — and no text a caller chose');
        assert.equal(typeof requestedAt.toMillis, 'function', 'the time the throttle reads is on the row');
        assert.equal(typeof notifiedAt.toMillis, 'function');
        // A public, unauthenticated endpoint that RECORDS a request and resets NOTHING (CLAUDE.md): no
        // password, claim, session or account is touched, no reset is stamped, and the row is all it writes.
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [], 'a reset REQUEST changed an account');
        assert.deepEqual(stamps, [], 'a reset REQUEST stamped resetAt');
        assert.deepEqual(Object.keys(db._dump('resetRequests')), [MEMBER]);
        assert.deepEqual(db._dump('passwordStatus'), {});
    });

    test('every admin on the list is told, whoever is covering (owner, 24 Dec 2026)', async () => {
        const { eps, sends } = build({ existingUsers: [{ uid: 'uid_cover', email: emailFor(COVER), customClaims: { admin: true, name: COVER, member: COVER } }] });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.deepEqual(sends.map((s) => s.uids), [[ADMIN_UID, 'uid_cover']]);
    });

    test('an admin whose uid cannot be resolved sends NOTHING, rather than falling back', async () => {
        // The failure direction that matters: "no targets" must mean silence. Falling back to everyone would
        // broadcast a named colleague's lockout at the moment the addressing failed.
        const { eps, sends } = build({ adminResolves: false });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));

        assert.equal(sends.length, 0);
        // ...and the REQUEST still succeeds. The row in Firestore is the doorbell; the push is a
        // courtesy on top, and losing the courtesy must never lose the request.
        assert.equal(out.code, 200);
    });

    // ONE RULE FOR EVERY ADMIN NOTICE (Nov 2026 review). This lookup took whatever account held the
    // admin's derived address, while the Error Log's required it to be enabled and carry the claim —
    // the loose one was the notice that names a locked-out colleague. Both now ask enabledAdminUids.
    test('an account at the admin\'s address WITHOUT the admin claim is not told — and nothing widens', async () => {
        const { eps, sends } = build({ adminAccount: { customClaims: { name: ADMIN, member: ADMIN } } });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(sends.length, 0, 'an account Set up accounts never made an admin is not the admin');
        assert.equal(out.code, 200, 'and the request is still recorded');
    });

    test('a member whose account still carries an admin claim is NOT told — the admin is a NAME, not a claim', async () => {
        // The two gates are the server's list of admin names AND the claim on that account. Here a
        // colleague's account carries a stale admin claim: only the claim filter would let it through,
        // so the name list alone must keep a locked-out colleague's name off their lock screen.
        const staleUid = `uid_${emailFor(MEMBER2).split('@')[0]}`;
        const { eps, sends } = build({ existingUsers: [{ uid: staleUid, email: emailFor(MEMBER2),
            customClaims: { admin: true, name: MEMBER2, member: MEMBER2 } }] });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 200);
        assert.equal(sends.length, 1, 'exactly one push');
        assert.deepEqual(sends[0].uids, [ADMIN_UID], 'the admin by name, and not the colleague with a stale claim');
    });

    test('a DISABLED admin account is not told either', async () => {
        const { eps, sends } = build({ adminAccount: { disabled: true, customClaims: { admin: true } } });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(sends.length, 0);
        assert.equal(out.code, 200);
    });

    test('a throttled repeat does not ring the admin again', async () => {
        // The per-member throttle is the notification's rate limit too — without that, anyone with
        // the URL could ring the admin's phone at will.
        const { eps, sends } = build({ seed: { resetRequests: { [MEMBER]: { requestedAt: { toMillis: () => NOW } } } } });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(sends.length, 0);
    });

    test('a recorded request and a throttled repeat get the IDENTICAL answer (v18.94)', async () => {
        // The endpoint and the roster names are both public, so an answer that told the two apart would let anybody
        // poll the names and learn who is locked out RIGHT NOW. The difference belongs in the log line, where only
        // the admin sees it. Until the test audit (7 Nov 2026), `{ ok: true, throttled: !recorded }` left every lane
        // green.
        const recorded = build();
        const first = await call(recorded.eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(recorded.sends.length, 1, 'fixture check: the first request was recorded');

        const throttled = build({ seed: { resetRequests: { [MEMBER]: { requestedAt: { toMillis: () => NOW } } } } });
        const repeat = await call(throttled.eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(throttled.sends.length, 0, 'fixture check: the repeat really was throttled');

        assert.deepEqual(repeat, first, 'the two answers must not differ in anything a caller can read');
    });

    // …NOR IN WHEN THEY ARRIVE (functions-core-4, 10 Nov 2026). The bodies were identical, but a
    // throttled repeat answered after two round trips and a recorded request after four to six, so
    // timing the public endpoint told the same story the body was written to hide.
    test('a recorded request and a throttled repeat are both answered no sooner than the floor', async () => {
        const FLOOR = 120;
        const timed = async (world) => {
            const t0 = Date.now();
            const out = await call(world.eps.requestPasswordReset, reqFor(MEMBER));
            return { out, ms: Date.now() - t0 };
        };
        const recorded = build({ answerFloorMs: FLOOR });
        const throttled = build({ answerFloorMs: FLOOR, seed: { resetRequests: { [MEMBER]: { requestedAt: { toMillis: () => NOW } } } } });
        const a = await timed(recorded);
        const b = await timed(throttled);
        assert.equal(recorded.sends.length, 1, 'fixture check: recorded');
        assert.equal(throttled.sends.length, 0, 'fixture check: throttled');
        for (const [what, r] of [['recorded', a], ['throttled', b]]) {
            assert.equal(r.out.code, 200);
            assert.ok(r.ms >= FLOOR - 2, `a ${what} answer arrived after ${r.ms} ms, inside the ${FLOOR} ms floor`);
        }
    });

    test('production holds the answer for its own floor — the seam is not left at zero', async () => {
        const { eps } = build({ answerFloorMs: null, seed: { resetRequests: { [MEMBER]: { requestedAt: { toMillis: () => NOW } } } } });
        const t0 = Date.now();
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 200);
        // 3 s since the claim took two attempts (review, 11 Nov 2026): one backoff of it fits under the floor.
        assert.ok(Date.now() - t0 >= 2_900, `a throttled repeat was answered after ${Date.now() - t0} ms`);
    });

    // THE ADMIN'S PUSH IS A COURTESY ON TOP OF THE ROW, and two protections keep it one (test audit, 7 Nov 2026 —
    // each could be deleted with every test green, the push seam being exercised only on `resetMemberPassword`). The
    // row in Firestore is the doorbell: once written the member has been heard, and nothing the push service does
    // afterwards may turn that into an error telling them nobody was.
    test('a push service that never answers cannot hold up a request that was recorded', async () => {
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            const { eps, sends, db } = build({ pushHangs: true });
            const pending = call(eps.requestPasswordReset, reqFor(MEMBER));
            // Let the handler record the row and reach the push, then let the 10 s limit expire.
            for (let i = 0; i < 50 && sends.length === 0; i++) await new Promise(r => setImmediate(r));
            assert.equal(sends.length, 1, 'fixture check: the handler reached the push');
            mock.timers.tick(10_000);
            // Bounded, never a bare `await pending`: if the limit is gone the request never answers,
            // and an unbounded await would hang past `finally`, leaving the mocked clock in place
            // for every test after this one — one regression reported as eighty.
            let out = null;
            pending.then(o => { out = o; });
            for (let i = 0; i < 50 && out === null; i++) await new Promise(r => setImmediate(r));
            assert.ok(out, 'the request answered once the 10-second limit expired');
            assert.equal(out.code, 200, 'recorded is recorded, however long the push service takes');
            assert.ok(db._dump('resetRequests')[MEMBER], 'and the row is there');
        } finally { mock.timers.reset(); }
    });

    test('a request posted as a Buffer body is recorded like any other (functions-core-8)', async () => {
        // The inline reader re-parsed only a body that was not an object — and a Buffer is one — so
        // the same `{ member }` answered 200 as JSON or a string and 400 "Missing member" as bytes.
        const { eps, db } = build();
        const out = await call(eps.requestPasswordReset, reqWith(Buffer.from(JSON.stringify({ member: MEMBER }))));
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.ok(db._dump('resetRequests')[MEMBER], 'the request was not recorded');
    });

    test('a push that throws cannot fail a request that was recorded', async () => {
        const { eps, db } = build({ pushFail: 'push service down' });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 200);
        assert.deepEqual(out.body, { ok: true });
        assert.ok(db._dump('resetRequests')[MEMBER], 'the row was written before the push was tried');
    });

    // WORK THAT OUTLIVES THE ANSWER (functions-core-6, 10 Nov 2026). The 10-second race stops the WAITING, not the
    // work: a notify still running when the member is answered finishes whenever the instance next runs. By then the
    // admin may have reset the member and cleared the row — and a merge-write of `notifiedAt` brought it back,
    // holding that one field, as a request nobody made (and started the five-minute quiet window at the wrong
    // moment).
    test('a notify that finishes after the admin cleared the row does not bring the row back', async () => {
        const w = build({ pushDeferred: true });
        const pending = call(w.eps.requestPasswordReset, reqFor(MEMBER));
        for (let i = 0; i < 100 && w.sends.length === 0; i++) await new Promise(r => setImmediate(r));
        assert.equal(w.sends.length, 1, 'fixture check: the admin push is in flight');
        assert.ok(w.db._dump('resetRequests')[MEMBER], 'fixture check: the request was recorded');
        w.db._delete('resetRequests', MEMBER);   // the admin resets the member and clears the row
        w.acceptPush(1);                          // ...and only now does the push service accept
        const out = await pending;
        assert.equal(out.code, 200);
        assert.equal(w.db._dump('resetRequests')[MEMBER], undefined,
            'the cleared request came back as a row holding only notifiedAt');
    });

    test('a push service that stalls on BOTH tries is given up inside the 10-second budget, its claim released', async () => {
        // One try fitted the budget at 5 s each and the second did not, so the release ran after the answer had gone.
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            const { eps, sends, db } = build({ pushTimesOut: true });
            let out = null;
            call(eps.requestPasswordReset, reqFor(MEMBER)).then(o => { out = o; });
            let seconds = 0;
            for (; seconds < 20 && !out; seconds++) {
                for (let i = 0; i < 50 && !out; i++) await new Promise(r => setImmediate(r));
                if (!out) mock.timers.tick(1_000);
            }
            assert.equal(sends.length, 2, 'fixture check: it was tried twice');
            assert.equal(out?.code, 200);
            assert.ok(seconds < 10, `answered after ${seconds} s, by the budget running out`);
            assert.ok(!('notifyClaimedAt' in db._dump('resetRequests')[MEMBER]), 'the claim still holds the queue');
        } finally { mock.timers.reset(); }
    });
});

// ── THE DOOR ITSELF: ITS METHOD, ITS THROTTLE, ITS TWO WINDOWS (test audit, 22 Dec 2026) ───────
// Every throttle and coalescing case above SEEDS the stamp it then finds, at "just now". So nothing asked whether the
// endpoint writes the time its own throttle reads (with `requestedAt` off the row, no repeat was ever absorbed), how
// long either window is (one second passed as well as ten minutes and five), whether the count adds up across
// requests, or whether this public endpoint answers a GET — each survived a mutation with the whole Functions lane
// green.
describe('the reset request: its method, its throttle and its two windows', () => {
    const minutesAgo = (m) => ({ toMillis: () => NOW - m * 60_000 });

    test('a GET is refused and records nothing — the same request as a POST is recorded', async () => {
        const asGet = build();
        const refused = await call(asGet.eps.requestPasswordReset, { ...reqFor(MEMBER), method: 'GET', query: { member: MEMBER } });
        assert.equal(refused.code, 405);
        assert.deepEqual(asGet.db._dump('resetRequests'), {}, 'a link or a prefetch filed a reset request');
        assert.deepEqual(asGet.sends, [], 'and rang the admin');
        const asPost = build();
        assert.equal((await call(asPost.eps.requestPasswordReset, reqFor(MEMBER))).code, 200, 'the control: only the method differs');
        assert.deepEqual(Object.keys(asPost.db._dump('resetRequests')), [MEMBER]);
    });

    test('a second request straight after the first is absorbed — one row, counted once, one push', async () => {
        // Nothing seeded: the repeat is throttled by the stamp the FIRST request wrote.
        const { eps, sends, db } = build();
        assert.equal((await call(eps.requestPasswordReset, reqFor(MEMBER))).code, 200);
        assert.equal((await call(eps.requestPasswordReset, reqFor(MEMBER))).code, 200);
        assert.equal(db._dump('resetRequests')[MEMBER].count, 1, 'the repeat was counted — the throttle found no stamp to read');
        assert.equal(sends.length, 1, 'and rang the admin a second time');
    });

    test('the throttle is ten minutes: a repeat at nine is absorbed, at eleven it is recorded and counted on top', async () => {
        for (const [mins, count, pushes] of [[9, 3, 0], [11, 4, 1]]) {
            const kept = minutesAgo(600);
            const { eps, sends, db } = build({ seed: { resetRequests: { [MEMBER]: {
                memberName: MEMBER, count: 3, requestedAt: minutesAgo(mins), notifiedAt: kept } } } });
            assert.equal((await call(eps.requestPasswordReset, reqFor(MEMBER))).code, 200);
            const row = db._dump('resetRequests')[MEMBER];
            assert.equal(row.count, count, `a repeat ${mins} minutes after the last: the count the admin reads as "how stuck"`);
            assert.equal(sends.length, pushes, `a repeat ${mins} minutes after the last`);
            if (pushes === 0) assert.equal(row.notifiedAt, kept, 'an absorbed repeat leaves the row as it was');
        }
    });

    test('one admin push per five minutes: four minutes after the last another member is covered, six minutes after rings', async () => {
        for (const [mins, pushes] of [[4, 0], [6, 1]]) {
            const { eps, sends, db } = build({ seed: { resetRequests: { [MEMBER2]: {
                memberName: MEMBER2, count: 1, requestedAt: minutesAgo(mins), notifiedAt: minutesAgo(mins) } } } });
            assert.equal((await call(eps.requestPasswordReset, reqFor(MEMBER))).code, 200);
            assert.equal(db._dump('resetRequests')[MEMBER].count, 1, 'recorded either way');
            assert.equal(sends.length, pushes, `the admin was last told ${mins} minutes ago`);
            if (pushes) assert.equal(sends[0].payload.title, '🙋 Reset requests — 2 waiting', 'and the push counts the whole queue');
        }
    });

    test('a name with stray spaces around it is the same member', async () => {
        const { eps, db } = build();
        const out = await call(eps.requestPasswordReset, reqFor(`  ${MEMBER} `));
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.deepEqual(Object.keys(db._dump('resetRequests')), [MEMBER]);
    });

    test('a body that names nobody is a 400, and nothing is written or sent', async () => {
        for (const body of [{}, { member: '   ' }, { member: 7 }, undefined]) {
            const { eps, db, sends } = build();
            const out = await call(eps.requestPasswordReset, reqWith(body));
            assert.equal(out.code, 400, JSON.stringify(body));
            assert.deepEqual(db._dump('resetRequests'), {});
            assert.deepEqual(sends, []);
        }
    });

    test('a request that could not be written is a 500 — never the ok a recorded one gets — and rings nobody', async () => {
        // The member reads "ok" as "the admin has been asked". Answered ok here, they would wait for a
        // reset nobody knows they need.
        const { eps, db, sends } = build({ recordTxFail: 14 });   // UNAVAILABLE
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 500);
        assert.deepEqual(out.body, { error: 'Could not record the request' });
        assert.deepEqual(db._dump('resetRequests'), {});
        assert.deepEqual(sends, []);
    });
});

// ── THE PUBLIC DOORBELL ONLY RINGS FOR NAMES ON THE SERVER ROSTER ──────────────────────────────
// `requestPasswordReset` is unauthenticated: anybody who can reach the URL can POST any body.
// One line stands between that and an attacker-chosen string, doing two jobs: it bounds a shared collection to the
// ~50 roster names, and it is the INJECTION BOUNDARY for a value rendered into the admin's Operations card and a push
// HEADLINE on their lock screen (the module: the name "came from OUR list, never the request body").
// Nothing tested it: the suite never called this endpoint with a name off the roster, so deleting the check left both
// lanes green — while its AUTHENTICATED sibling `resetMemberPassword` has always carried this case ('Z. Nobody' →
// 404). The guard matters more on the door with no lock.
describe('the public reset request refuses a name the SERVER roster does not know', () => {
    test('an unknown name is refused, and nothing is written or sent', async () => {
        const { eps, db, sends } = build();
        const out = await call(eps.requestPasswordReset, reqFor('Z. Nobody'));

        assert.equal(out.code, 404);
        assert.deepEqual(db._dump('resetRequests'), {},
            'no row under a name the admin could not act on even if they wanted to');
        assert.equal(sends.length, 0,
            'and the admin phone is not rung about somebody who does not exist');
    });

    test('a name shaped like markup never reaches the queue', async () => {
        // The card renders the name and the push carries it in a headline. Refusing at the door makes the value
        // downstream a roster name rather than a string somebody chose, the property every consumer of that field
        // relies on without checking.
        const { eps, db } = build();
        const out = await call(eps.requestPasswordReset, reqFor('<img src=x onerror=alert(1)>'));

        assert.equal(out.code, 404);
        assert.deepEqual(Object.keys(db._dump('resetRequests')), []);
    });

    test('a name carrying a path separator never becomes a document id', async () => {
        // The member name IS the document id. A value with a slash in it is not a document at that
        // path — in real Firestore it is a different collection depth entirely, and the write fails
        // in a way nothing here would report. It never gets that far.
        const { eps, db } = build();
        const out = await call(eps.requestPasswordReset, reqFor('a/b/c'));

        assert.equal(out.code, 404);
        assert.deepEqual(Object.keys(db._dump('resetRequests')), []);
    });

    test('a real roster name in the same shape still works', async () => {
        // The guard on the guard. All three refusals above would pass just as well if the endpoint
        // had simply stopped recording anything at all.
        const { eps, db } = build();
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));

        assert.equal(out.code, 200);
        assert.deepEqual(Object.keys(db._dump('resetRequests')), [MEMBER]);
    });
});

describe('coalescing counts notifications SENT, not requests arrived (v21.85)', () => {
    // The distinction is the whole point. Suppressing a second member's notification is only
    // defensible if the first one actually reached somebody; otherwise a burst of two locked-out
    // colleagues produces total silence, and the log line claims the admin was told.

    test('an accepted push records that the admin was reached', async () => {
        const { eps, db } = build();
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        const row = db._dump('resetRequests')[MEMBER];
        assert.ok(row.notifiedAt, 'notifiedAt is stamped once a subscription accepted the push');
        assert.equal(typeof row.notifiedAt.toMillis, 'function', 'stamped as a timestamp, not a sentinel');
    });

    test('and then coalesces the next member inside the window', async () => {
        const { eps, sends } = build();
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        await call(eps.requestPasswordReset, reqFor(MEMBER2));
        assert.equal(sends.length, 1, 'one push covers the burst — the tag carries the queue depth');
    });

    test('a push NOBODY accepted is not recorded as a notification', async () => {
        // The admin's only subscription predates the `owner` stamp, or the push service had a bad
        // minute. Either way nothing was delivered, so nothing may be written down as delivered.
        const { eps, db, sends } = build({ pushAccepts: 0 });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(sends.length, 2, 'it was attempted, and tried once more (review, 11 Nov 2026)');
        assert.equal(db._dump('resetRequests')[MEMBER].notifiedAt, undefined,
            'but not recorded as having reached anyone');
    });

    test('so the NEXT locked-out member still rings the phone', async () => {
        // This is the defect the v21.83 review found: under the old `requestedAt` criterion, member
        // one's failed push silenced member two for the rest of the window. Nothing was lost — the
        // rows are authoritative — but the phone stayed quiet and the logs said otherwise.
        const { eps, sends } = build({ pushAccepts: 0 });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        await call(eps.requestPasswordReset, reqFor(MEMBER2));
        // Two each: a push that reached nobody is tried once more (review, 11 Nov 2026).
        assert.equal(sends.length, 4, 'both members\' pushes go out while none of them is landing');
    });

    test('a row written before v21.85 has no notifiedAt, and fails OPEN', async () => {
        // The transition itself: every existing row carries requestedAt and no notifiedAt. Reading
        // an absent stamp as "recently notified" would silence the queue for a whole window on the
        // deploy; reading it as "no evidence" notifies, which is the right way for this to be wrong.
        const { eps, sends } = build({
            seed: { resetRequests: { [MEMBER2]: { requestedAt: { toMillis: () => NOW } } } },
        });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(sends.length, 1);
    });
});

// ONE PUSH PER BURST, DECIDED BY A CLAIM (sign-in review, Nov 2026). Every coalescing test above is
// SEQUENTIAL, so each request found the stamp the one before it left. A real burst is parallel, and
// read → send → stamp let every request read the rows before any push had been stamped: a reviewer
// drove this handler with fifty names at once and the admin's phone got fifty pushes.
describe('a burst of reset requests rings the admin ONCE, however parallel', () => {
    const { resolveRosterAuthConfig } = require('./functions/account-rules.js');
    const burst = resolveRosterAuthConfig(SERVER_ROSTER).processMembers
        .filter((n) => n !== ADMIN).slice(0, 20);
    const seededClaim = (claimMs) => ({ seed: { resetRequests: {
        [MEMBER2]: { requestedAt: { toMillis: () => NOW }, notifyClaimedAt: { toMillis: () => claimMs } } } } });

    test('twenty names at once send one push, and no claim outlives it', async () => {
        assert.equal(burst.length, 20, 'fixture check: the roster has twenty names to burst with');
        // The push is HELD while the burst runs (review, 11 Nov 2026): a fake that accepted at once
        // stamped `notifiedAt` before the others read the rows, and the test passed with the claim deleted.
        const { eps, sends, db, acceptPush } = build({ pushDeferred: true });
        let answered = 0;
        const all = Promise.all(burst.map((n) => call(eps.requestPasswordReset, reqFor(n)).then((o) => { answered++; return o; })));
        for (let i = 0; i < 2000 && answered < burst.length - 1; i++) await new Promise((r) => setImmediate(r));
        assert.equal(sends.length, 1, `while one push was on its way, ${sends.length} were sent`);
        acceptPush(1);
        const outs = await all;
        assert.ok(outs.every((o) => o.code === 200), 'every request is recorded and answered alike');
        const rows = Object.values(db._dump('resetRequests'));
        assert.equal(rows.length, burst.length, 'every request has its row');
        assert.equal(sends.length, 1, `one push for the burst, not ${sends.length}`);
        assert.equal(rows.filter((r) => r.notifiedAt).length, 1, 'one row records the push that went');
        assert.ok(rows.every((r) => !('notifyClaimedAt' in r)), 'and the claim went with the send');
    });

    test('a request that finds another row SENDING leaves the push to it', async () => {
        const { eps, sends, db } = build(seededClaim(Date.now() - 2_000));
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 200);
        assert.ok(db._dump('resetRequests')[MEMBER], 'recorded all the same');
        assert.equal(sends.length, 0, 'the push in flight covers it');
    });

    test('a claim stamped a moment AHEAD of this clock still holds; one far ahead does not', async () => {
        // shouldNotifyAdmin ignores a future `notifiedAt` as clock skew; a claim must not be, or two
        // instances a few ms apart would each read the other's fresh claim as "not yet". But a claim
        // far in the future (a clock far out) would otherwise hold the queue until that time came.
        for (const [aheadMs, expected] of [[500, 0], [10 * 60_000, 1]]) {
            const { eps, sends } = build(seededClaim(Date.now() + aheadMs));
            await call(eps.requestPasswordReset, reqFor(MEMBER));
            assert.equal(sends.length, expected, `a claim ${aheadMs} ms ahead`);
        }
    });

    test('a claim older than its life is ignored, so a sender that died cannot hold the queue', async () => {
        const { eps, sends } = build(seededClaim(Date.now() - 60_000));
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(sends.length, 1);
    });

    test('a send nobody accepted, or one that threw, is tried once more and then releases its claim', async () => {
        for (const opts of [{ pushAccepts: 0 }, { pushFail: 'push service down' }]) {
            const { eps, db, sends } = build(opts);
            await call(eps.requestPasswordReset, reqFor(MEMBER));
            assert.equal(sends.length, 2, `tried, and tried once more — never a third time (${JSON.stringify(opts)})`);
            const row = db._dump('resetRequests')[MEMBER];
            assert.ok(!('notifyClaimedAt' in row), `the claim was released (${JSON.stringify(opts)})`);
            assert.equal(row.notifiedAt, undefined, 'and nothing records the admin as reached');
        }
    });

    test('a claim that lost the burst (ABORTED) or found its row cleared (NOT_FOUND) stands aside', async () => {
        for (const code of [10, 5]) {
            const { eps, sends } = build({ claimTxFail: code });
            const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
            assert.equal(out.code, 200, 'the request is recorded whatever the claim does');
            assert.equal(sends.length, 0, `code ${code}: another request is sending, or nothing is waiting`);
        }
    });

    test('any other failure to read the queue still notifies, with a count of 1', async () => {
        const { eps, sends } = build({ claimTxFail: 14 });   // UNAVAILABLE
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(sends.length, 1, 'a possibly-low count still does its job, where no push does not');
    });

    // A REQUEST THAT STOOD ASIDE FOR A PUSH THAT THEN REACHED NOBODY (review, 11 Nov 2026). It found the
    // sender's claim and left the ringing to it; with no second try it waited for whoever asked next.
    test('a push that reached nobody is tried again, carrying the request that stood aside for it', async () => {
        const w = build({ pushDeferred: true });
        const first = call(w.eps.requestPasswordReset, reqFor(MEMBER));
        for (let i = 0; i < 200 && w.sends.length === 0; i++) await new Promise((r) => setImmediate(r));
        assert.equal(w.sends.length, 1, 'fixture check: the first push is on its way');
        const out = await call(w.eps.requestPasswordReset, reqFor(MEMBER2));
        assert.equal(out.code, 200);
        assert.equal(w.sends.length, 1, 'fixture check: the second request found the claim and stood aside');
        w.acceptPush(0);                                       // the first push reaches nobody
        for (let i = 0; i < 200 && w.sends.length === 1; i++) await new Promise((r) => setImmediate(r));
        assert.equal(w.sends.length, 2, 'nobody was told about either request');
        assert.match(JSON.stringify(w.sends[1].payload), /2 waiting/, 'the second try carries the queue as it stands');
        w.acceptPush(1);
        await first;
        const rows = w.db._dump('resetRequests');
        assert.ok(rows[MEMBER].notifiedAt, 'the push that got through is recorded');
        assert.ok(!('notifyClaimedAt' in rows[MEMBER]), 'and its claim went with it');
    });

    // A BURST HELD RECORDED REQUESTS PAST THE ANSWER FLOOR (review, 11 Nov 2026): each of the SDK's five
    // attempts backs off up to 3.4 s, while a throttled repeat never runs the claim and met the floor.
    test('a claim that keeps losing to the burst stops after two attempts and stands aside', async () => {
        const { eps, sends } = build({ claimConflicts: 2 });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 200);
        assert.equal(sends.length, 0, 'a third attempt was made — every retry is a backoff the caller can time');
    });

    test('push keys that will not load still release the claim', async () => {
        const { eps, db, sends } = build({ vapidFail: true });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 200);
        assert.equal(sends.length, 0, 'fixture check: nothing could be sent');
        assert.ok(!('notifyClaimedAt' in db._dump('resetRequests')[MEMBER]), 'the claim held the queue for 15 s');
    });
});

// A DISABLED ACCOUNT (sign-in review, Nov 2026). The request recorded it as `provisioned`, so the card
// said "Reset below", and a reset answered ok while the account stayed disabled: the admin then told
// the member to sign in to an account that could not be used. Set up accounts is the remedy.
describe('a disabled account is named as one, and a reset refuses it', () => {
    const disabled = (name) => ({ uid: uidFor(name), email: emailFor(name), displayName: name, disabled: true,
        customClaims: { name, member: name } });

    test('the request records the account as disabled, beside provisioned', async () => {
        const { eps, db } = build({ existingUsers: [disabled(MEMBER)] });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        const row = db._dump('resetRequests')[MEMBER];
        assert.equal(row.provisioned, true);
        assert.equal(row.disabled, true);
    });

    test('a name with no account is recorded as such — the card then says Set up accounts, not Reset', async () => {
        const { eps, db } = build({ adminResolves: false });
        await call(eps.requestPasswordReset, reqFor(ADMIN));
        assert.equal(db._dump('resetRequests')[ADMIN].provisioned, false);
    });

    test('a lookup that failed clears an older row\'s answers rather than keeping them', async () => {
        const { eps, db } = build({ authFail: { getUserByEmail: emailFor(MEMBER) },
            seed: { resetRequests: { [MEMBER]: { provisioned: false, disabled: true, requestedAt: { toMillis: () => NOW - 3_600_000 } } } } });
        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 200, 'the request is recorded however the lookup went');
        const row = db._dump('resetRequests')[MEMBER];
        assert.equal(row.count, 1, 'fixture check: recorded again');
        assert.ok(!('provisioned' in row) && !('disabled' in row), `the card would read an old answer: ${JSON.stringify(row)}`);
    });

    test('an enabled account records disabled: false, so a merge cannot keep an old true', async () => {
        const { eps, db } = build({ seed: { resetRequests: { [MEMBER]: { disabled: true, requestedAt: { toMillis: () => NOW - 3_600_000 } } } } });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(db._dump('resetRequests')[MEMBER].disabled, false);
    });

    // @guards reset-refuses-disabled
    test('a reset of a disabled account is refused with the remedy, and nothing changes', async () => {
        const { eps, authOps, stamps } = build({ existingUsers: [disabled(MEMBER)] });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 409);
        assert.match(String(out.body && out.body.error), /disabled[\s\S]*Set up accounts/);
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [], 'no Auth change at all');
        assert.deepEqual(stamps, [], 'and no resetAt stamp');
    });

    test('an account registered from OUTSIDE is still taken back, disabled or not', async () => {
        // takeBack re-enables on purpose (v24.56): the account is not the member's yet, so there is no
        // leaver's decision to respect. The refusal must not swallow it.
        const outsider = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: 'anything', disabled: true };
        const { eps, authOps } = build({ existingUsers: [outsider] });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 200, JSON.stringify(out.body));
        const write = authOps.find((o) => o.op === 'updateUser' && o.patch && 'password' in o.patch);
        assert.equal(write && write.patch.disabled, false, 'taken back AND enabled');
    });
});

describe('resetMemberPassword refuses BEFORE it writes', () => {
    // Every guard here is individually tested elsewhere. What is not is the order: a handler that
    // reset the account and then returned 403 would satisfy every status-code assertion ever
    // written about it. So each refusal case asserts on the Auth operations that did NOT happen.

    const passwordWrites = (authOps) =>
        authOps.filter((o) => o.op === 'updateUser' && o.patch && 'password' in o.patch);

    // The method check had no test (test audit, Dec 2026): deleted, all 173 here passed. A reset is a change,
    // and a change is never something a GET — a link, a prefetch — may carry out, whoever's token rides on it.
    test('a GET is refused, with the admin\'s own token and the member named — and the same request as a POST resets', async () => {
        const asGet = build();
        const refused = await call(asGet.eps.resetMemberPassword, { ...asAdmin({ member: MEMBER }), method: 'GET', query: { member: MEMBER } });
        assert.equal(refused.code, 405);
        assert.deepEqual(asGet.authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [], 'nothing was changed on the way to the refusal');
        const asPost = build();
        assert.equal((await call(asPost.eps.resetMemberPassword, asAdmin({ member: MEMBER }))).code, 200, 'the control: only the method differs');
        assert.equal(passwordWrites(asPost.authOps).length, 1);
    });

    // @guards reset-requires-admin, require-admin-claim
    test('a non-admin token is refused, and no password is rewritten', async () => {
        const { eps, authOps } = build({ token: { name: MEMBER } });   // signed in, not an admin
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 403);
        assert.deepEqual(passwordWrites(authOps), [], 'nothing was reset on the way to the refusal');
    });

    test('an admin claim on an account away from its roster address is refused', async () => {
        for (const email of ['someone@example.com', emailFor(MEMBER)]) {
            const { eps, authOps } = build({ token: { admin: true, name: ADMIN, member: ADMIN, email } });
            assert.equal((await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }))).code, 403, email);
            assert.deepEqual(passwordWrites(authOps), []);
        }
    });

    test('a manager claim is not enough — only admin', async () => {
        // `manager` writes overrides on members' behalf all day; it must not reach a credential.
        const { eps, authOps } = build({ token: { manager: true, name: MANAGER } });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 403);
        assert.deepEqual(passwordWrites(authOps), []);
    });

    test('an unverifiable token is refused', async () => {
        const { eps, authOps } = build({ token: null });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 401);
        assert.deepEqual(passwordWrites(authOps), []);
    });

    // THREE REFUSALS NOTHING DROVE (test audit, 22 Dec 2026). The 404 names the remedy the admin acts on;
    // with it gone the same case answered the generic 500. And the generic failure answered `200 { ok: true }`
    // with every test green — an "ok" for a reset that changed nothing.
    test('a member with no account at all is a 404 naming the remedy, and nothing is stamped or changed', async () => {
        const { eps, authOps, stamps, sends } = build({ adminResolves: false });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: ADMIN }));
        assert.equal(out.code, 404);
        assert.match(String(out.body && out.body.error), /no sign-in account for G\. Miller yet[\s\S]*Set up accounts/);
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), []);
        assert.deepEqual(stamps, [], 'a reset that found no account was stamped all the same');
        assert.deepEqual(sends, []);
    });

    test('an account look-up that fails is a 500 — never an ok — and nothing is stamped, changed or sent', async () => {
        const { eps, authOps, stamps, sends } = build({ authFail: { getUserByEmail: emailFor(MEMBER) } });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 500);
        assert.deepEqual(out.body, { error: 'Reset failed' });
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), []);
        assert.deepEqual(stamps, []);
        assert.deepEqual(sends, []);
    });

    test('a body that names nobody is a 400, and nothing is stamped or changed', async () => {
        for (const body of [{}, { member: '   ' }, { member: 7 }]) {
            const { eps, authOps, stamps } = build();
            const out = await call(eps.resetMemberPassword, asAdmin(body));
            assert.equal(out.code, 400, JSON.stringify(body));
            assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), []);
            assert.deepEqual(stamps, []);
        }
    });

    test('a name with stray spaces around it is the same member — their account, under their roster name', async () => {
        const { eps, authOps, stamps } = build();
        const out = await call(eps.resetMemberPassword, asAdmin({ member: `  ${MEMBER} ` }));
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.equal(out.body.member, MEMBER);
        assert.deepEqual(passwordWrites(authOps).map((o) => o.uid), [`uid_${emailFor(MEMBER).split('@')[0]}`]);
        assert.deepEqual(stamps.map((s) => s.member), [MEMBER], 'the stamp is on the roster name, not the typed one');
    });

    // The REVOCATION check runs as a loop over every admin endpoint: see "every admin endpoint checks the token
    // for REVOCATION" below.

    // @guards reset-on-roster-only
    test('a member the SERVER roster does not know is refused, whatever the body says', async () => {
        // B4: the target list is server-owned. A client-supplied name reaching updateUser would let
        // an admin account reset something outside the roster entirely.
        const { eps, authOps } = build();
        const out = await call(eps.resetMemberPassword, asAdmin({ member: 'Z. Nobody' }));
        assert.equal(out.code, 404);
        assert.deepEqual(passwordWrites(authOps), []);
    });
});

// ── EVERY ADMIN ENDPOINT CHECKS THE TOKEN FOR REVOCATION, NOT MERELY FOR SIGNATURE ─────────────
// A disabled or revoked admin's cached ID token stays cryptographically VALID for up to an hour. `checkRevoked` is
// the whole difference between "was an admin" and "is an admin", and what that hour buys differs by endpoint:
//   · `setupRosterAuth` is the worst: a revoked admin can re-stamp every claim tier on the roster AND run the leaver
//     sweep (`removeOrphans` + `confirmOrphanRemoval`), disabling colleagues' accounts after their own access was
//     pulled.
//   · `resetMemberPassword` hands somebody else's account a guessable password.
//   · `getSignInStats` and `getAccountSetupGaps` leak provisioning state, and the second one NAMES.
// This was one test on one endpoint, and dropping the flag on the other three left every lane green, so it is a LOOP,
// and each failure message names which endpoint let a revoked admin through.
// Two assertions per endpoint, failing in different ways: the first is the flag itself; the second drives a genuinely
// revoked admin through the real handler and asserts the refusal — what the flag is FOR, and the only half that would
// survive the revocation check moving somewhere else.
// @guards sign-in-stats-admin, setup-gaps-admin
describe('every admin endpoint checks the token for REVOCATION, not merely for signature', () => {
    const ADMIN_ENDPOINTS = [
        { name: 'setupRosterAuth',     run: (eps) => call(eps.setupRosterAuth, asAdmin({})) },
        { name: 'resetMemberPassword', run: (eps) => call(eps.resetMemberPassword, asAdmin({ member: MEMBER })) },
        { name: 'issueRecoveryCode',   run: (eps) => call(eps.issueRecoveryCode, asAdmin({ member: MEMBER, lostDevice: true })) },
        { name: 'getSignInStats',      run: (eps) => call(eps.getSignInStats, getAsAdmin()) },
        { name: 'getAccountSetupGaps', run: (eps) => call(eps.getAccountSetupGaps, getAsAdmin()) },
    ];

    for (const { name, run } of ADMIN_ENDPOINTS) {
        test(`${name} asks Firebase to check revocation`, async () => {
            const { eps, authOps } = build();
            await run(eps);
            const verify = authOps.find((o) => o.op === 'verifyIdToken');
            assert.ok(verify, `${name} never verified a token at all`);
            assert.equal(verify.checkRevoked, true,
                `${name} verified the SIGNATURE only — a revoked admin keeps it for up to an hour`);
        });

        test(`${name} refuses a revoked admin, and changes nothing on the way`, async () => {
            // The token is perfectly valid; only its owner's access is gone. An endpoint that
            // dropped the flag would be served the admin claim here and do the whole job.
            const { eps, authOps } = build({ tokenRevoked: true });
            const out = await run(eps);

            assert.equal(out.code, 401, `${name} served a revoked admin (HTTP ${out.code})`);
            assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [],
                `${name} touched accounts before refusing a revoked admin`);
        });
    }

    // @guards setup-requires-admin, require-admin-check-revoked
    test('the leaver sweep in particular never runs for a revoked admin', async () => {
        // Named separately because it is the irreversible one: `setupRosterAuth` with both flags
        // disables accounts and revokes their sessions. Somebody whose own access has just been
        // pulled must not be able to spend the rest of the hour pulling everybody else's.
        const leaver = { uid: 'uid_leaver', email: 'x.gone@myb-roster.local', disabled: false };
        const { eps, authOps } = build({ tokenRevoked: true, existingUsers: [leaver] });
        const out = await call(eps.setupRosterAuth,
            asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));

        assert.equal(out.code, 401);
        assert.ok(!authOps.some((o) => o.op === 'updateUser' && o.patch && o.patch.disabled === true),
            'nobody was disabled');
        assert.ok(!authOps.some((o) => o.op === 'revokeRefreshTokens'), 'and nobody was signed out');
    });
});

describe('resetMemberPassword does the whole job when it does proceed', () => {
    test('it resets the right account, revokes, and flags them un-migrated', async () => {
        const { eps, authOps, db } = build();
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));

        assert.equal(out.code, 200);
        const write = authOps.find((o) => o.op === 'updateUser');
        assert.equal(write.uid, `uid_${emailFor(MEMBER).split('@')[0]}`, "the member's own account");
        // The surname default, lowercased and padded to Firebase's six-character minimum. Asserted
        // by VALUE: a reset that set some other string would lock the member out of the very
        // account this endpoint exists to give them back.
        assert.equal(write.patch.password, 'spexample');
        // The member's OWN sessions, by uid: `some(revokeRefreshTokens)` passed with the admin's account revoked.
        assert.deepEqual(authOps.filter((o) => o.op === 'revokeRefreshTokens').map((o) => o.uid), [write.uid],
            'other devices are signed out — a reset that left them running is not a reset');
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op) && o.uid !== write.uid), [],
            'nothing is changed on any other account');
        assert.ok(db._dump('passwordStatus')[MEMBER].resetAt,
            'stamped back to surname-default so the migration nudge returns');
    });

    test('an account this server never stamped is TAKEN BACK — named, other sign-ins unlinked, signed out (v24.56)', async () => {
        const outsider = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: 'anything', disabled: false,
            providerData: [{ providerId: 'password' }, { providerId: 'google.com' }] };
        const { eps, authOps } = build({ existingUsers: [outsider] });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER, revoke: false }));
        assert.equal(out.code, 200);
        const write = authOps.find((o) => o.op === 'updateUser');
        assert.equal(write.patch.displayName, MEMBER);
        assert.deepEqual(write.patch.providersToUnlink, ['google.com'], 'the outsider\'s other way in goes');
        assert.ok(authOps.some((o) => o.op === 'revokeRefreshTokens'), 'and their sessions end even with revoke:false');
        assert.equal(out.body.takenBack, true, 'reported, so Operations can say Set up accounts is next');
        assert.equal(out.body.notified, false, 'and the outsider\'s devices are not sent the reset notice');
    });

    // A code answered the member's request and took it off the queue; a Reset, the same answer the older way, left it there,
    // so the admin was asked for ever about somebody already let in.
    describe('their request has been answered, so it leaves the queue', () => {
        const waiting = () => ({ resetRequests: { [MEMBER]: { memberName: MEMBER, count: 1 }, 'Q. Other': { memberName: 'Q. Other', count: 1 } } });
        test('by a reset, a lost phone\'s included — and nobody else\'s goes', async () => {
            for (const body of [{ member: MEMBER }, { member: MEMBER, lostDevice: true }]) {
                const { eps, db } = build({ seed: waiting() });
                assert.equal((await call(eps.resetMemberPassword, asAdmin(body))).code, 200);
                assert.deepEqual(Object.keys(db._dump('resetRequests')), ['Q. Other']);
            }
        });
        test('not by a reset that was refused, nor for an account taken back, which waits on Set up accounts', async () => {
            const off = build({ seed: waiting(), stampFail: 'firestore down' });
            assert.equal((await call(off.eps.resetMemberPassword, asAdmin({ member: MEMBER }))).code, 503);
            assert.ok(off.db._dump('resetRequests')[MEMBER]);
            const taken = build({ seed: waiting(), existingUsers: [{ uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: 'anything', disabled: false, providerData: [{ providerId: 'password' }] }] });
            assert.equal((await call(taken.eps.resetMemberPassword, asAdmin({ member: MEMBER }))).body.takenBack, true, 'fixture check');
            assert.ok(taken.db._dump('resetRequests')[MEMBER], 'they still cannot use the app, and the queue says what is next');
        });
        test('one that cannot be cleared does not turn a done reset into a failed one', async (t) => {
            t.mock.method(console, 'error', () => {});
            const { eps, db } = build({ seed: waiting() });
            const collection = db.collection.bind(db);
            db.collection = (name) => (name === 'resetRequests' ? { doc: () => ({ delete: async () => { throw new Error('unavailable'); } }) } : collection(name));
            const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
            assert.equal(out.code, 200);
            assert.equal(out.body.revoked, true);
        });
    });

    test('a reset signs the other devices out whatever the body says — revoke:false is retired', async () => {
        // It existed for the Phase-2 migration nudge, which the forced overlay replaced; nothing
        // sends it (Operations passes true), and a reset that left the lost phone signed in would
        // not be the reset the admin pressed (functions-core-9).
        const { eps, authOps } = build();
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER, revoke: false }));
        assert.equal(out.code, 200);
        assert.equal(authOps.filter((o) => o.op === 'revokeRefreshTokens').length, 1);
        assert.equal(out.body.revoked, true);
    });

    test('a failed REVOCATION does not report the reset as failed either', async () => {
        // v21.86, external audit. Revocation was a bare await inside the outer try, so a failure took the whole call
        // to the generic 500 — skipping the resetAt stamp. The admin was told nothing happened about an account now
        // sitting on the surname default, whose reasonable next step is to retry, or to tell the member their old
        // password is fine.
        const { eps, authOps, db } = build({ authFail: { revokeRefreshTokens: 'network' } });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));

        assert.equal(out.code, 200, 'the password change is irreversible — it is reported');
        assert.equal(out.body.revoked, false, 'and `revoked` says what HAPPENED');
        assert.equal(out.body.revokeFailed, true, 'named explicitly, because a live session may remain');
        assert.ok(authOps.some((o) => o.op === 'updateUser' && o.patch.password),
            'the password really was rewritten');
        assert.ok(db._dump('passwordStatus')[MEMBER].resetAt,
            'and the stamp still ran — it used to be skipped, leaving the table wrong as well');
    });

    test('`revoked` reports the outcome, not the request', async () => {
        // The old field echoed the REQUEST back, so it read `true` on exactly the path where the
        // revocation had failed. A caller cannot distinguish those, and this one now can.
        const { eps } = build({ authFail: { revokeRefreshTokens: 'network' } });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER, revoke: true }));
        assert.equal(out.body.revoked, false);

        const { eps: ok } = build();
        const good = await call(ok.resetMemberPassword, asAdmin({ member: MEMBER, revoke: true }));
        assert.equal(good.body.revoked, true);
        assert.equal(good.body.revokeFailed, undefined, 'and nothing is flagged when nothing failed');
    });

    // ── THE STAMP IS THE CONTROL, SO IT COMES FIRST (functions-core-2, 10 Nov 2026) ──────────────
    // `resetAt` is what a forgotten device's silent sign-in is refused against (AUTH_AND_SESSIONS 23), and the reset
    // has just made the surname — the password that sign-in tries — valid again. Stamped AFTER the credential, a
    // failed write was answered `200, stamped: false`, and the lost phone the admin was signing out signed straight
    // back in. Now no reset proceeds without its stamp.
    test('resetAt is written BEFORE the password changes', async () => {
        const { eps, authOps, stamps } = build();
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 200);
        const reset = authOps.findIndex((o) => o.op === 'updateUser' && o.patch && 'password' in o.patch);
        assert.ok(reset >= 0, 'the password was reset');
        assert.equal(stamps.length, 1);
        assert.ok(stamps[0].at <= reset, 'the stamp landed after the credential changed — a failure between them strands the reset');
    });

    test('a stamp that cannot be written stops the reset — nothing changes, and the admin is told to try again', async () => {
        const { eps, authOps, sends } = build({ stampFail: 'firestore down' });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 503, 'a reset without its stamp would let the signed-out devices back in');
        assert.match(out.body.error, /nothing was changed/);
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [], 'no credential, session or claim was touched');
        assert.deepEqual(sends, [], 'and the member is not told of a reset that did not happen');
    });
});

describe('setupRosterAuth stamps claims from the SERVER roster, never the request', () => {
    // This is B4's entire promise, and it is a property of the wiring: `claimsForTier` and
    // `resolveRosterAuthConfig` are each thoroughly tested, and both would keep passing if the
    // handler fed them the request body.

    const claimFor = (authOps, name) =>
        authOps.find((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(name))?.claims;

    // @guards setup-claims-sets
    test('a body claiming the caller is an admin changes nobody s tier', async () => {
        const { eps, authOps } = build();
        await call(eps.setupRosterAuth, asAdmin({
            // Everything a tampered client could try: promote a member, demote the real admin,
            // and shrink the roster to just themselves.
            members: [MEMBER],
            admin:   [MEMBER],
            manager: [MEMBER],
            adminNames: [MEMBER],
        }));

        assert.deepEqual(claimFor(authOps, MEMBER), { name: MEMBER, member: MEMBER },
            'an ordinary member gets the name claim and nothing else, however they ask');
        assert.deepEqual(claimFor(authOps, ADMIN), { admin: true, name: ADMIN, member: ADMIN },
            'and the real admin keeps admin — the body could not demote them either');
    });

    // @guards setup-admin-set
    test('the manager tier comes from the server list too', async () => {
        const { eps, authOps } = build();
        await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(claimFor(authOps, MANAGER), { manager: true, name: MANAGER, member: MANAGER });
    });

    // A CLAIM THE SERVER NO LONGER GIVES GOES ON THE NEXT RUN: the handler stamps the claims it computes rather than adding
    // to the ones an account has. So the account starts WITH one, and a handler that merged would leave it there.
    test('a claim no longer given is gone the next time it runs', async () => {
        const former = { uid: uidFor(MEMBER2), email: emailFor(MEMBER2), displayName: MEMBER2, disabled: false,
            customClaims: { name: MEMBER2, member: MEMBER2, linksDesigner: true } };
        const { eps, authOps } = build({ existingUsers: [former] });
        await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(claimFor(authOps, MEMBER2), { name: MEMBER2, member: MEMBER2 });
    });

    test('a non-admin caller creates no accounts and sets no claims', async () => {
        const { eps, authOps } = build({ token: { manager: true, name: MANAGER } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(out.code, 403);
        assert.deepEqual(authOps.filter((o) => o.op !== 'verifyIdToken'), [],
            'the refusal happens before any account work');
    });

    // The method check had no test (test audit, 22 Dec 2026): switched off, the whole Functions lane passed.
    // This is the endpoint that makes accounts, stamps tiers and disables leavers; none of that is a GET's to do.
    test('a GET is refused with the admin\'s own token and provisions nobody — the same request as a POST does', async () => {
        const leaver = { uid: 'uid_leaver', email: 'x.gone@myb-roster.local', disabled: false };
        const sweep = { removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] };
        const asGet = build({ existingUsers: [leaver] });
        const refused = await call(asGet.eps.setupRosterAuth, { ...asAdmin(sweep), method: 'GET', query: sweep });
        assert.equal(refused.code, 405);
        assert.deepEqual(asGet.authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [], 'an account was made, stamped or disabled by a GET');
        assert.deepEqual(asGet.stamps, []);
        const asPost = build({ existingUsers: [leaver] });
        const done = await call(asPost.eps.setupRosterAuth, asAdmin(sweep));
        assert.equal(done.code, 200, 'the control: only the method differs');
        assert.equal(done.body.created.length, expectedAccounts());
        assert.equal(done.body.disabled.length, 1);
    });

    // The password a new account is made with was asserted nowhere: any other string passed, and the member
    // the admin tells "your password is your surname" could not sign in.
    test('a new account is made on the member\'s surname default, under the roster\'s name', async () => {
        const { eps, authOps } = build();
        await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(authOps.find((o) => o.op === 'createUser' && o.email === emailFor(MEMBER)),
            { op: 'createUser', email: emailFor(MEMBER), password: 'spexample', displayName: MEMBER });
    });
});

// ── THE MEMBER CLAIM, AND TAKING BACK AN ACCOUNT THE SERVER NEVER MADE (v24.24) ─────────────────
// v24.23 made `name` believable only from the member's own email-bound password account. What it could not close: a
// roster name with NO account yet can be registered from outside at its derived email, and that account passes the
// binding. Two server halves close it, and both are wiring:
//   · every provisioned account carries `member`, a claim no display name, client call or sign-in method can produce
//     — so once the rules require it, a self-registered account believes nothing;
//   · an existing account with no server claim at all was not made by this server, so Set up accounts TAKES IT BACK
//     before stamping it — otherwise its first run would hand an outsider the claims.
// The costs are not symmetrical: adopting an outsider's account as found is the breach; resetting a genuine member's
// account is an inconvenience. So the reclaim keys on the account having NO claim at all: every account provisioned
// before today carries `name`, and any claim is proof that this server or an admin touched it, since nothing else can
// set one.
describe('setupRosterAuth stamps `member`, and takes back an account it never stamped', () => {
    const claimFor = (authOps, name) =>
        authOps.find((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(name))?.claims;
    const outsiderAccount = (name) => ({ uid: uidFor(name), email: emailFor(name), displayName: 'anything', disabled: false });
    const legacyAccount = (name) => ({ uid: uidFor(name), email: emailFor(name), displayName: name, disabled: false, customClaims: { name } });

    test('every provisioned account gets `name` and `member`, and both are that account\'s own name', async () => {
        // The `name` claim is what per-member override isolation and staffContact ownership are built on:
        // an account without one can sign in and then write nowhere, which presents as "the app is broken
        // for me" rather than as an auth error.
        const { eps, authOps } = build();
        await call(eps.setupRosterAuth, asAdmin({}));
        const stamps = authOps.filter((o) => o.op === 'setCustomUserClaims');
        assert.equal(stamps.length, expectedAccounts(), 'every account the roster names was stamped');
        for (const s of stamps) {
            assert.ok(typeof s.claims.name === 'string' && s.claims.name, `an account was left without a name claim: ${s.uid}`);
            assert.equal(s.claims.member, s.claims.name, `member must equal name for ${s.claims.name}`);
        }
    });

    test('an account with no server claim is reset to the default and signed out BEFORE it is stamped', async () => {
        const linked = { ...outsiderAccount(MEMBER), providerData: [{ providerId: 'password' }, { providerId: 'google.com' }] };
        const { eps, authOps } = build({ existingUsers: [linked] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(out.code, 200);
        assert.deepEqual(out.body.reclaimed, [MEMBER]);
        assert.ok(!out.body.skipped.includes(MEMBER), 'a reclaim is not a benign "already existed"');

        const ops = authOps.filter((o) => o.uid === uidFor(MEMBER));
        const i = (op) => ops.findIndex((o) => o.op === op);
        const reset = ops.find((o) => o.op === 'updateUser');
        assert.equal(reset.patch.password, 'spexample', 'the password the member would have been given');
        assert.equal(reset.patch.displayName, MEMBER, 'and the roster\'s display name, not the outsider\'s');
        assert.equal(reset.patch.disabled, false, 'and ENABLED: it is about to carry the member\'s claims, and is theirs to sign in to');
        assert.ok(i('revokeRefreshTokens') > i('updateUser'), 'every session on it is revoked after the reset');
        assert.deepEqual(reset.patch.providersToUnlink, ['google.com'], 'the outsider\'s other way in goes');
        assert.ok(i('setCustomUserClaims') > i('revokeRefreshTokens'), 'and only THEN are the claims stamped');
        assert.equal(claimFor(authOps, MEMBER).member, MEMBER);
    });

    test('an account provisioned before `member` existed is adopted as it stands — NOT reset', async () => {
        // Every real account today carries `name` and no `member`. Resetting those would sign the
        // whole station out and put everyone back on their surname.
        const { eps, authOps } = build({ existingUsers: [legacyAccount(MEMBER)] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(out.body.reclaimed, []);
        assert.ok(out.body.skipped.includes(MEMBER));
        const mine = authOps.filter((o) => o.uid === uidFor(MEMBER));
        assert.equal(mine.filter((o) => o.op === 'revokeRefreshTokens').length, 0, 'no session is ended');
        assert.equal(mine.filter((o) => o.op === 'updateUser' && 'password' in (o.patch || {})).length, 0, 'no password is touched');
        assert.deepEqual(claimFor(authOps, MEMBER), { name: MEMBER, member: MEMBER }, 'it simply gains `member`');
    });

    test('an account an admin gave a claim BY HAND is adopted, never reset', async () => {
        // operations-account-setup.js tells an admin with no admin claim to set one in the console, which produces `{
        // admin: true }` and no name. Only the Admin SDK or the console can set a claim, so ANY claim is proof the
        // account is not self-registered — and resetting it would reset the admin pressing the button and revoke the
        // session making the call.
        // THE ADMIN'S OWN ACCOUNT (Nov 2026): this fixture gave the hand-set claim to an ordinary member, and since
        // the sign-in audit (D3) a member whose `admin` Set up accounts takes away IS signed out — "setupRosterAuth
        // signs out an account whose tier it takes away" has that case. The recovery described here is the admin's,
        // whose tier the run keeps.
        const acct = { ...outsiderAccount(ADMIN), customClaims: { admin: true } };
        const { eps, authOps } = build({ existingUsers: [acct] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(out.body.reclaimed, []);
        const mine = authOps.filter((o) => o.uid === uidFor(ADMIN));
        assert.equal(mine.filter((o) => o.op === 'revokeRefreshTokens').length, 0, 'no session is ended');
        assert.equal(mine.filter((o) => o.op === 'updateUser' && 'password' in (o.patch || {})).length, 0, 'no password is touched');
        assert.equal(claimFor(authOps, ADMIN).member, ADMIN, 'it is stamped as it stands');
    });

    test('an empty claims object is no claim — still an outsider\'s', async () => {
        const acct = { ...outsiderAccount(MEMBER), customClaims: {} };
        const { eps } = build({ existingUsers: [acct] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(out.body.reclaimed, [MEMBER]);
    });

    test('a take-back leaves the member the Settings nudge an admin reset gives', async () => {
        const { eps, db } = build({ existingUsers: [outsiderAccount(MEMBER)] });
        await call(eps.setupRosterAuth, asAdmin({}));
        assert.ok(db._dump('passwordStatus')[MEMBER]?.resetAt, 'resetAt is stamped for the member');
    });

    // FAIL CLOSED. The take-back is a security control, so a take-back that did not complete must not
    // be followed by the stamp — the outsider would keep their password AND gain the member's claims,
    // and the next run would see a claim and adopt the account for good.
    for (const step of ['updateUser', 'revokeRefreshTokens']) {
        test(`a take-back whose ${step} fails stamps NO claims, and says it was a take-back`, async () => {
            const { eps, authOps } = build({ existingUsers: [outsiderAccount(MEMBER)], authFail: { [step]: 'boom' } });
            const out = await call(eps.setupRosterAuth, asAdmin({}));
            assert.equal(claimFor(authOps, MEMBER), undefined, 'the member\'s claims never reach that account');
            assert.deepEqual(out.body.reclaimed, []);
            assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (reclaim-failed`)), out.body.failed.join(' | '));
        });
    }

    // functions-core-2: the stamp is what refuses a device that signed in on this account before the
    // take-back, so it lands first — and a take-back that cannot stamp does not happen at all.
    test('a take-back stamps resetAt BEFORE it resets the password', async () => {
        const { eps, authOps, stamps } = build({ existingUsers: [outsiderAccount(MEMBER)] });
        await call(eps.setupRosterAuth, asAdmin({}));
        const reset = authOps.findIndex((o) => o.op === 'updateUser' && o.uid === uidFor(MEMBER));
        const mine = stamps.filter((s) => s.member === MEMBER);
        assert.equal(mine.length, 1);
        assert.ok(reset >= 0 && mine[0].at <= reset, 'the account was reset before its stamp landed');
    });

    test('a take-back whose stamp fails touches nothing on the account and stamps no claims', async () => {
        const { eps, authOps } = build({ existingUsers: [outsiderAccount(MEMBER)], stampFail: 'firestore down' });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(authOps.filter((o) => o.uid === uidFor(MEMBER) && AUTH_MUTATIONS.includes(o.op)), [],
            'the outsider\'s account was changed without the stamp that keeps its old sessions out');
        assert.deepEqual(out.body.reclaimed, []);
        assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (reclaim-failed`)), out.body.failed.join(' | '));
    });
});


// ── A DISABLED ACCOUNT IS NEVER HANDED BACK AS IT WAS (lead-1, whole-app fix, 10 Nov 2026) ─────
// A leaver's account is DISABLED, not deleted, and keeps its claims and its password. When the same initial and
// surname come back onto the roster — the leaver returning, or a new starter who shares them — the derived email is
// the same account. Re-enabled as it stood, whoever knew the leaver's password signed in as the member on the roster
// today. Now it is put back on the surname default, signed out and stamped exactly as an admin reset is, its old push
// records go, it is given its own claims, and only then is it enabled — and the admin is told, by name.
describe('setupRosterAuth never re-enables an account on its old password', () => {
    const disabledAccount = (name) => ({ uid: uidFor(name), email: emailFor(name), displayName: name, disabled: true,
        customClaims: { name, member: name }, providerData: [{ providerId: 'password' }, { providerId: 'google.com' }] });

    test('it is reset, signed out, stamped and its old push records released — and only THEN enabled', async () => {
        const { eps, authOps, stamps, released } = build({ existingUsers: [disabledAccount(MEMBER)] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(out.code, 200);
        assert.deepEqual(out.body.reclaimed, [MEMBER], 'reported by name — the admin must tell them their password is their surname');
        assert.ok(!out.body.skipped.includes(MEMBER), 'not a benign "already existed"');

        const ops = authOps.filter((o) => o.uid === uidFor(MEMBER));
        const reset = ops.find((o) => o.op === 'updateUser' && o.patch && 'password' in o.patch);
        assert.ok(reset, 'the account came back on the password its previous holder chose');
        assert.equal(reset.patch.password, 'spexample', 'the surname default, as a new account would get');
        assert.equal(reset.patch.disabled, undefined, 'not enabled in the step that resets it');
        assert.deepEqual(reset.patch.providersToUnlink, ['google.com'], 'the previous holder\'s other way in goes');
        const at = (pred) => ops.findIndex(pred);
        const iReset  = at((o) => o === reset);
        const iRevoke = at((o) => o.op === 'revokeRefreshTokens');
        const iEnable = at((o) => o.op === 'updateUser' && o.patch && o.patch.disabled === false);
        const iClaims = at((o) => o.op === 'setCustomUserClaims');
        assert.ok(iRevoke > iReset, 'every old session is revoked');
        assert.ok(iClaims > iRevoke, 'claimed once its credential and sessions are dealt with');
        // It carries the claims it was disabled with: enabled first, a stamp that then failed left it usable at the
        // previous holder's tier until a later run (25 Dec 2026).
        assert.ok(iEnable > iClaims, 'and enabled only after that');
        const stamp = stamps.find((s) => s.member === MEMBER);
        assert.ok(stamp && stamp.at <= authOps.indexOf(reset), 'resetAt is stamped first — the previous holder\'s devices must type a password');
        assert.deepEqual(released, [uidFor(MEMBER)], 'the previous holder\'s phones stop receiving this member\'s notices');
    });

    for (const step of ['updateUser', 'revokeRefreshTokens', 'stamp']) {
        test(`if its ${step} fails the account stays DISABLED, gets no claims, and is reported`, async () => {
            const opts = step === 'stamp' ? { stampFail: 'firestore down' } : { authFail: { [step]: 'boom' } };
            const { eps, authOps } = build({ existingUsers: [disabledAccount(MEMBER)], ...opts });
            const out = await call(eps.setupRosterAuth, asAdmin({}));
            const ops = authOps.filter((o) => o.uid === uidFor(MEMBER));
            assert.ok(!ops.some((o) => o.op === 'updateUser' && o.patch && o.patch.disabled === false),
                'enabled although a step failed — the next run would then adopt it as it stands');
            assert.ok(!ops.some((o) => o.op === 'setCustomUserClaims'), 'claimed although a step failed');
            assert.deepEqual(out.body.reclaimed, []);
            assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (re-enable-failed`)), out.body.failed.join(' | '));
        });
    }

    // @guards setup-enable-after-claims
    test('a claim write that fails leaves it DISABLED — never usable at the tier its last holder had', async () => {
        const admin = { ...disabledAccount(MEMBER), customClaims: { name: MEMBER, member: MEMBER, admin: true } };
        const { eps, authOps } = build({ existingUsers: [admin], authFail: { setCustomUserClaims: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        const ops = authOps.filter((o) => o.uid === uidFor(MEMBER));
        assert.ok(ops.some((o) => o.op === 'setCustomUserClaims'), 'premise: the stamp was tried');
        assert.ok(!ops.some((o) => o.op === 'updateUser' && o.patch.disabled === false), 'enabled while it still says admin');
        assert.deepEqual(out.body.reclaimed, [], 'not reported as handed back');
        assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (re-enable-failed`) && /so it stays disabled/.test(f)), out.body.failed.join(' | '));
    });

    test('an enable that fails is reported, and the name is not told it was handed back', async () => {
        const { eps } = build({ existingUsers: [disabledAccount(MEMBER)], authFail: { enable: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(out.body.reclaimed, []);
        assert.ok(out.body.failed.includes(`${MEMBER} (re-enable-failed: unavailable)`), out.body.failed.join(' | '));
    });

    // A RELEASE THAT FAILS HOLDS THE ENABLE (review D4, Nov 2026). It used to be best-effort: the account
    // was enabled anyway, and an enabled roster member is never in `disabledLeaverUids`, so no later run
    // released the previous holder's records — their phones went on receiving this member's notices.
    test('a push-record release that fails keeps the account DISABLED, unclaimed, and reported', async () => {
        const { eps, authOps, released } = build({ existingUsers: [disabledAccount(MEMBER)], releaseFail: 'firestore down' });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(released, [uidFor(MEMBER)], 'premise: the release was tried');
        const ops = authOps.filter((o) => o.uid === uidFor(MEMBER));
        assert.ok(!ops.some((o) => o.op === 'updateUser' && o.patch && o.patch.disabled === false),
            'enabled although the previous holder\'s devices still receive this member\'s notices');
        assert.ok(!ops.some((o) => o.op === 'setCustomUserClaims'), 'claimed although the re-enable was held');
        assert.deepEqual(out.body.reclaimed, [], 'not reported as handed back');
        const line = out.body.failed.find((f) => f.startsWith(`${MEMBER} (re-enable-failed`));
        assert.ok(line, out.body.failed.join(' | '));
        assert.match(line, /notification records could not be removed \(firestore down\), so it stays disabled — run Set up accounts again/);
    });
});

// ── AN ACCOUNT CLAIMED FOR SOMEBODY ELSE IS NOT ADOPTED (cross-area lead, 10 Nov 2026) ─────────
// Set up accounts stamps the roster name's claims onto whatever account holds that name's email, and
// adopted any account already carrying a claim. If an account provisioned for one member ever came to
// hold a not-yet-provisioned colleague's address (an email change, wherever the project allows one),
// the next run handed it that colleague's identity and tier — a manager's, say. The test is the
// email: an account belongs here only if the member its claims name derives to this address. A
// renamed member whose spelling still derives the same address passes, and so does `{ admin: true }`.
describe('setupRosterAuth and the admin reset refuse an account whose claims name another member', () => {
    const movedAccount = { uid: 'uid_moved', email: emailFor(MEMBER2), displayName: MEMBER, disabled: false,
        customClaims: { name: MEMBER, member: MEMBER } };

    test('Set up accounts reports it and stamps nothing on it', async () => {
        const { eps, authOps } = build({ existingUsers: [movedAccount] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(out.code, 200);
        assert.deepEqual(authOps.filter((o) => o.uid === 'uid_moved' && AUTH_MUTATIONS.includes(o.op)), [],
            `${MEMBER}'s account was given ${MEMBER2}'s identity`);
        assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER2} (`) && f.includes(MEMBER)), out.body.failed.join(' | '));
        assert.ok(!out.body.skipped.includes(MEMBER2) && !out.body.reclaimed.includes(MEMBER2));
    });

    test('a renamed member whose spelling still derives the same address IS adopted', async () => {
        const renamed = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: 'l. SPEXAMPLE', disabled: false,
            customClaims: { name: 'l. SPEXAMPLE', member: 'l. SPEXAMPLE' } };
        const { eps, authOps } = build({ existingUsers: [renamed] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.ok(out.body.skipped.includes(MEMBER), out.body.failed.join(' | '));
        const stamp = authOps.find((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(MEMBER));
        assert.equal(stamp && stamp.claims.member, MEMBER, 'the same person, re-stamped under the roster spelling');
    });

    test('the admin reset refuses it too — no password, no revocation, no notice', async () => {
        const { eps, authOps, sends, stamps } = build({ existingUsers: [movedAccount] });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER2 }));
        assert.equal(out.code, 409);
        assert.match(out.body.error, new RegExp(MEMBER.replace('.', '\\.')));
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [], 'another member\'s account was reset');
        assert.deepEqual(sends, []);
        assert.deepEqual(stamps, [], 'and no reset was recorded against the member asked about');
    });
});

// A just-created account whose first stamp fails is claimless — and the NEXT run's take-back reads
// "no claim" as an outsider's account: password reset to the surname, every session revoked. So a
// failed stamp on an account this run created is retried once, straight away (Sep 2026 review).
describe('a new account\'s first claim stamp is retried once', () => {
    test('a transient failure on a just-created account is retried, and nothing is reported failed', async () => {
        const { eps, authOps } = build({ authFail: { setCustomUserClaimsTimes: 1 } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        const first = authOps.find((o) => o.op === 'setCustomUserClaims');
        const forFirst = authOps.filter((o) => o.op === 'setCustomUserClaims' && o.uid === first.uid);
        assert.equal(forFirst.length, 2, 'the failed stamp was tried again');
        assert.ok(!out.body.failed.some((f) => /claim-failed/.test(f)), out.body.failed.join(' | '));
    });

    test('two failures in a row are still reported', async () => {
        const { eps } = build({ authFail: { setCustomUserClaimsTimes: 2 } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(out.body.failed.filter((f) => /claim-failed/.test(f)).length, 1);
    });

    test('an account that already existed is stamped once — the retry is the new account\'s alone', async () => {
        const kept = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: MEMBER, disabled: false,
            customClaims: { name: MEMBER, member: MEMBER } };
        const { eps, authOps } = build({ existingUsers: [kept], authFail: { setCustomUserClaims: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(authOps.filter((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(MEMBER)).length, 1);
        assert.equal(authOps.filter((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(MEMBER2)).length, 2,
            'fixture check: a just-created account was tried twice');
        assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (claim-failed`)), out.body.failed.join(' | '));
    });
});

// ── A TIER TAKEN AWAY STOPS AT ONCE (sign-in audit D3, Nov 2026) ────────────────────────────────
// setCustomUserClaims replaces the claims, but a token already issued keeps the old ones until it renews — up to an
// hour of a removed manager or admin still holding the tier. So the account's refresh tokens are revoked when a run
// takes one away, and every checkRevoked endpoint refuses the old tier at once. Never for the same tier or a higher
// one: a revocation signs the member out of every device.
describe('setupRosterAuth signs out an account whose tier it takes away', () => {
    const roster = (/** @type {any} */ roles) => ({ activeMembers: [ADMIN, MEMBER, MANAGER],
        roles: { admin: [ADMIN], manager: [], ...roles } });
    const holding = (name, claims) => ({ uid: uidFor(name), email: emailFor(name), displayName: name, disabled: false,
        customClaims: { name, member: name, ...claims } });
    const revokesOf = (authOps, name) => authOps.filter((o) => o.op === 'revokeRefreshTokens' && o.uid === uidFor(name));

    for (const [what, claims, roles] of [
        ['a manager taken off the manager list', { manager: true }, {}],
        ['an admin taken off the admin list', { admin: true }, {}],
        // A claim set in the console names nobody (`name` and `member` absent): still held, and still taken away.
        ['a member given admin by hand, who is not on the admin list', { admin: true, name: undefined, member: undefined }, {}],
    ]) {
        test(`${what} is signed out, AFTER the lesser claims are on`, async () => {
            const { eps, authOps } = build({ rosterJson: roster(roles), existingUsers: [holding(MEMBER, claims)] });
            const out = await call(eps.setupRosterAuth, asAdmin({}));
            assert.deepEqual(out.body.demoted, [MEMBER], JSON.stringify(out.body));
            const stamp = authOps.findIndex((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(MEMBER));
            assert.deepEqual(authOps[stamp].claims, { name: MEMBER, member: MEMBER }, 'fixture check: the tier went');
            const revokes = revokesOf(authOps, MEMBER);
            assert.equal(revokes.length, 1, 'the old tier\'s sessions were left running');
            assert.ok(authOps.indexOf(revokes[0]) > stamp, 'revoked before the new claims were on — the next token would carry the old tier');
        });
    }

    for (const [what, claims, roles] of [
        ['the same tier', { manager: true }, { manager: [MEMBER] }],
        ['a rise from member to manager', {}, { manager: [MEMBER] }],
        ['a rise from manager to admin', { manager: true }, { admin: [ADMIN, MEMBER] }],
        ['a retired claim, which grants nothing', { linksDesigner: true }, {}],
    ]) {
        test(`${what} signs nobody out`, async () => {
            const { eps, authOps } = build({ rosterJson: roster(roles), existingUsers: [holding(MEMBER, claims)] });
            const out = await call(eps.setupRosterAuth, asAdmin({}));
            assert.deepEqual(revokesOf(authOps, MEMBER), [], 'a member whose tier stayed or rose was signed out of every device');
            assert.deepEqual(out.body.demoted, []);
        });
    }

    // @guards setup-demotion-signs-out
    test('a sign-out that fails is reported — the old tier lasts until the token renews', async () => {
        const { eps, authOps } = build({ rosterJson: roster({}), existingUsers: [holding(MEMBER, { manager: true })],
            authFail: { revokeRefreshTokens: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(out.body.demoted, []);
        assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (lost manager but could not be signed out`)), out.body.failed.join(' | '));
        assert.deepEqual(authOps.find((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(MEMBER)).claims,
            { name: MEMBER, member: MEMBER }, 'the claims were still corrected');
    });

    test('a claim stamp that fails signs nobody out — the account still holds the tier', async () => {
        const { eps, authOps } = build({ rosterJson: roster({}), existingUsers: [holding(MEMBER, { manager: true })],
            authFail: { setCustomUserClaims: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(revokesOf(authOps, MEMBER), []);
        assert.deepEqual(out.body.demoted, []);
    });

    test('a re-enabled account is signed out once, by the re-enable — never a second time for its tier', async () => {
        const leaver = { ...holding(MEMBER, { manager: true }), disabled: true };
        const { eps, authOps } = build({ rosterJson: roster({}), existingUsers: [leaver] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(out.body.reclaimed, [MEMBER], 'fixture check: re-enabled');
        assert.equal(revokesOf(authOps, MEMBER).length, 1);
        assert.deepEqual(out.body.demoted, []);
    });
});

// ── A NEW ACCOUNT IS STAMPED BEFORE IT IS CREATED (sign-in audit E3, Nov 2026) ──────────────────
// The take-back and the re-enable stamp resetAt first; the CREATE path did not. An account deleted in
// the console and made again therefore inherited the member's old passwordSetAt: shown as "Own" in
// Account status, no forced change, and an old device's silent sign-in with the surname let straight
// back in (AUTH_AND_SESSIONS 23). The stamp must never touch an account that already exists — that
// would sign its member out of every device — so the endpoint asks the account list first.
describe('setupRosterAuth stamps a NEW account before creating it', () => {
    const createOf = (authOps, name) => authOps.findIndex((o) => o.op === 'createUser' && o.email === emailFor(name));

    test('the stamp lands before the account exists', async () => {
        const { eps, authOps, stamps, db } = build();
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.ok(out.body.created.includes(MEMBER), 'fixture check: created');
        const mine = stamps.filter((s) => s.member === MEMBER);
        assert.equal(mine.length, 1, 'one stamp for the new account');
        assert.ok(mine[0].at <= createOf(authOps, MEMBER), 'the account was created before its stamp');
        assert.ok(db._dump('passwordStatus')[MEMBER].resetAt, 'and the stamp is on the record');
    });

    test('an account that already exists is never stamped by it — its member stays signed in', async () => {
        const kept = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: MEMBER, disabled: false,
            customClaims: { name: MEMBER, member: MEMBER } };
        const setAt = { toMillis: () => NOW - 86_400_000 };
        const { eps, stamps, db, authOps } = build({ existingUsers: [kept], seed: { passwordStatus: { [MEMBER]: { passwordSetAt: setAt } } } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.ok(out.body.skipped.includes(MEMBER), 'fixture check: adopted as it stands');
        assert.equal(createOf(authOps, MEMBER), -1, 'an account just found was asked for again');
        assert.deepEqual(stamps.filter((s) => s.member === MEMBER), [], 'an existing account was stamped');
        assert.deepEqual(db._dump('passwordStatus')[MEMBER], { passwordSetAt: setAt }, 'their own password is still theirs');
    });

    test('a stamp that cannot be written creates NOTHING for that name, and says so', async () => {
        const { eps, authOps } = build({ stampFail: 'firestore down' });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(createOf(authOps, MEMBER), -1, 'the account was created without its stamp');
        assert.ok(!authOps.some((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(MEMBER)), 'or claimed');
        assert.ok(!out.body.created.includes(MEMBER));
        assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (stamp-failed`) && /no account was created/.test(f)),
            out.body.failed.join(' | '));
    });

    test('an account made since the look-up is taken on, not reported as a failure', async () => {
        const made = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: MEMBER, disabled: false,
            customClaims: { name: MEMBER, member: MEMBER } };
        const { eps } = build({ existingUsers: [made], authFail: { notYetListed: emailFor(MEMBER) } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.ok(out.body.skipped.includes(MEMBER), JSON.stringify(out.body));
        assert.deepEqual(out.body.failed, []);
    });

    test('a look-up that fails creates nothing either', async () => {
        const { eps, authOps, stamps } = build({ authFail: { getUsers: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(createOf(authOps, MEMBER), -1, 'created without knowing whether it existed');
        assert.deepEqual(stamps, [], 'and nothing was stamped on a guess');
        assert.ok(out.body.failed.some((f) => f.startsWith(`${MEMBER} (lookup-failed`)), out.body.failed.join(' | '));
    });
});

// WHO DID IT (25 Dec 2026). The roster lists more than one admin, and none of these left a line saying which: a reset
// that worked left none at all.
test('a run, a leaver disabled and a reset are each logged with the admin who did it — and no credential', async (t) => {
    const said = [];
    for (const level of ['log', 'warn', 'error']) t.mock.method(console, level, (...a) => { said.push(a.map(String).join(' ')); });
    const leaver = { uid: 'uid_leaver', email: 'x.gone@myb-roster.local', disabled: false };
    const { eps } = build({ existingUsers: [leaver] });
    await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));
    await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
    await call(eps.resetMemberPassword, asAdmin({ member: MEMBER2, lostDevice: true }));
    const by = emailFor(ADMIN);
    for (const line of [`[setupRosterAuth] Run by ${by}: accounts, and disabling leavers`,
        `[setupRosterAuth] Disabled + revoked leaver: ${leaver.email}, by ${by}`,
        `[resetMemberPassword] ${MEMBER} put back on the surname default by ${by}`,
        `[resetMemberPassword] ${MEMBER2} put back on the surname default by ${by} (lost or stolen phone)`]) {
        assert.ok(said.includes(line), `no line reads: ${line}`);
    }
    // The bearer, the password itself (the surname, when it stands alone) and any push address stay out of the log.
    for (const line of said) assert.doesNotMatch(line, /\btok\b|password[^.]*\b(spexample|haexample)\b|https:/i, line);
});

describe('setupRosterAuth previews leavers before it disables them', () => {
    const leaver = { uid: 'uid_leaver', email: 'x.gone@myb-roster.local', disabled: false };

    // @guards setup-dry-run-disables-nothing
    test('removeOrphans alone is a DRY RUN — it disables nobody', async () => {
        const { eps, authOps } = build({ existingUsers: [leaver] });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true }));

        assert.equal(out.body.orphanDryRun, true);
        assert.ok(out.body.orphansToDisable.some((l) => l.includes('x.gone')), 'it is listed');
        assert.ok(!authOps.some((o) => o.op === 'updateUser' && o.uid === leaver.uid && o.patch.disabled),
            'and nothing was disabled without a confirm');
    });

    test('with the confirm it disables AND revokes', async () => {
        // Disabling alone blocks the next sign-in and leaves an already-issued token working for
        // up to an hour — on an account that has just been declared a leaver.
        const { eps, authOps } = build({ existingUsers: [leaver] });
        const out = await call(eps.setupRosterAuth,
            asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));

        assert.ok(out.body.disabled.some((l) => l.includes('x.gone')));
        assert.ok(authOps.some((o) => o.op === 'updateUser' && o.uid === leaver.uid && o.patch.disabled === true));
        assert.ok(authOps.some((o) => o.op === 'revokeRefreshTokens' && o.uid === leaver.uid));
        assert.ok(!('orphanDryRun' in out.body) && !('orphansToDisable' in out.body),
            'a confirmed run was answered as a preview — the page would say these accounts WOULD be disabled');
    });

    // WHAT THE SWEEP SAYS WHEN A STEP OF IT FAILS (test audit, 22 Dec 2026): none of the three was driven, and
    // each report line could be deleted, or the best-effort sign-out made fatal, with every test green.
    test('a sign-out that fails still leaves the leaver disabled, reported as disabled, and off the broadcasts', async () => {
        const { eps, authOps, released } = build({ existingUsers: [leaver], authFail: { revokeRefreshTokens: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));
        assert.ok(authOps.some((o) => o.op === 'revokeRefreshTokens' && o.uid === leaver.uid), 'premise: the sign-out was tried');
        assert.ok(out.body.disabled.some((l) => l.includes('x.gone')), JSON.stringify(out.body));
        assert.ok(!out.body.failed.some((l) => l.includes('x.gone')), 'the account IS disabled — it is not a failure');
        assert.deepEqual(released, [leaver.uid], 'and its push records still go');
    });

    test('a leaver who could not be disabled is reported as failed — never as disabled', async () => {
        const { eps, released } = build({ existingUsers: [leaver], authFail: { updateUser: 'unavailable' } });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));
        assert.equal(out.code, 200);
        assert.ok(out.body.failed.some((l) => l.includes('x.gone')), `the admin is not told the leaver can still sign in: ${JSON.stringify(out.body)}`);
        assert.deepEqual(out.body.disabled, []);
        assert.deepEqual(released, [], 'an account still enabled keeps its records');
    });

    test('an account list that cannot be read disables nobody and SAYS the sweep failed — the accounts made before it are still reported', async () => {
        const { eps, authOps } = build({ existingUsers: [leaver], authFail: { listUsers: 'quota' } });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));
        assert.equal(out.code, 200, 'a 500 here would throw away the report of what WAS provisioned');
        assert.equal(out.body.orphanSweepFailed, true, 'without it the answer reads as "no leavers found"');
        assert.equal(out.body.created.length, expectedAccounts());
        assert.deepEqual(out.body.disabled, []);
        assert.ok(!authOps.some((o) => o.op === 'updateUser' && o.patch && o.patch.disabled === true));
    });

    // Whole-app review, H4. A leaver who never ran Sign out keeps an owner-stamped push record, and
    // `fanOutPush` consults no owner — so every Huddle, document and pay reminder went on reaching
    // their phone after the account was disabled.
    test('with the confirm, the leaver\'s push records go too — and only theirs', async () => {
        const { eps, released } = build({ existingUsers: [leaver] });
        await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));
        assert.deepEqual(released, [leaver.uid]);
    });

    // SIGN-IN AUDIT, 21 Dec 2026: driven through the preview and its confirm, because the address filter hid this account
    // from both, and from the account check that says no leaver can still sign in.
    test('an account holding a member\'s claims at another address is previewed by that name, then disabled', async () => {
        const moved = { uid: 'uid_moved', email: 'someone@example.com', disabled: false,
            customClaims: { name: MANAGER, member: MANAGER, manager: true } };
        const { eps, authOps } = build({ existingUsers: [moved] });
        const preview = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true }));
        assert.deepEqual(preview.body.orphansToDisable, [`${MANAGER} (now someone@example.com)`]);
        await call(eps.setupRosterAuth,
            asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: preview.body.orphanUids }));
        assert.ok(authOps.some((o) => o.op === 'updateUser' && o.uid === moved.uid && o.patch.disabled === true));
        assert.ok(authOps.some((o) => o.op === 'revokeRefreshTokens' && o.uid === moved.uid));
    });

    test('the dry run removes no push records of a leaver not yet disabled', async () => {
        const { eps, released } = build({ existingUsers: [leaver] });
        await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true }));
        assert.deepEqual(released, []);
    });

    test('a push clean-up that fails still reports the leaver as disabled', async () => {
        // The account IS disabled by then; the report says what happened to the account.
        const { eps } = build({ existingUsers: [leaver], releaseFail: 'firestore down' });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));
        assert.ok(out.body.disabled.some((l) => l.includes('x.gone')), JSON.stringify(out.body));
        assert.ok(!out.body.failed.some((l) => l.includes('x.gone')));
        assert.equal(out.body.leaverPushFailed, 1, 'and that their notifications were not stopped');
    });

    test('a current member is never swept, even one whose account already existed', async () => {
        const existing = { uid: uidFor(MEMBER), email: emailFor(MEMBER), disabled: false };
        const { eps, authOps } = build({ existingUsers: [existing] });
        await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [existing.uid] }));
        assert.ok(!authOps.some((o) => o.op === 'updateUser' && o.uid === existing.uid && o.patch.disabled === true),
            'the active set is built from the members actually processed, not from the request');
    });

    // A MANAGER WHO IS IN NO GRADE LIST (sign-in audit D4). resolveRosterAuthConfig unions the role
    // lists into the processed set, and that union is all that stands between such a manager and the
    // confirmed sweep — dropping `...manager` from it left every lane green.
    test('a confirmed sweep never disables a manager who is not in activeMembers', async () => {
        const managerAccount = { uid: uidFor(MANAGER), email: emailFor(MANAGER), displayName: MANAGER, disabled: false,
            customClaims: { name: MANAGER, member: MANAGER, manager: true } };
        const { eps, authOps } = build({
            rosterJson: { activeMembers: [ADMIN, MEMBER], roles: { admin: [ADMIN], manager: [MANAGER] } },
            existingUsers: [managerAccount],
        });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [managerAccount.uid] }));
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.ok(!authOps.some((o) => o.uid === managerAccount.uid && o.op === 'updateUser' && o.patch && o.patch.disabled === true),
            'the manager was disabled as a leaver');
        assert.deepEqual(out.body.disabled, [], 'and nobody was reported disabled');
        assert.deepEqual(authOps.find((o) => o.op === 'setCustomUserClaims' && o.uid === managerAccount.uid)?.claims,
            { name: MANAGER, member: MANAGER, manager: true }, 'they are processed, and keep the manager tier');
    });
});

// ── A CONFIRM DISABLES WHAT THE PREVIEW NAMED (review D1, Nov 2026) ─────────────────────────────
// The confirm recomputed the leavers and disabled whatever it found, which may not be what the admin
// read: a roster change deployed between the preview and the confirm made a colleague a "leaver" on a
// button that never named them. The client now sends the previewed uids back; the sweep disables the
// OVERLAP and names both kinds of difference.
describe('setupRosterAuth disables only the leavers the admin previewed', () => {
    const leaver = { uid: 'uid_leaver', email: 'x.gone@myb-roster.local', displayName: 'X. Gone', disabled: false };
    const newer  = { uid: 'uid_newer',  email: 'y.gone@myb-roster.local', displayName: 'Y. Gone', disabled: false };
    const confirmWith = (confirmUids) => asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids });
    const disabledUids = (authOps) => authOps.filter((o) => o.op === 'updateUser' && o.patch && o.patch.disabled === true).map((o) => o.uid);

    test('the preview carries each leaver\'s uid beside its label, in the same order', async () => {
        const { eps } = build({ existingUsers: [leaver, newer] });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true }));
        assert.deepEqual(out.body.orphansToDisable, ['X. Gone', 'Y. Gone']);
        assert.deepEqual(out.body.orphanUids, [leaver.uid, newer.uid]);
    });

    test('a leaver who appeared after the preview is left ENABLED and named — only the previewed one goes', async () => {
        const { eps, authOps, released } = build({ existingUsers: [leaver, newer] });
        const out = await call(eps.setupRosterAuth, confirmWith([leaver.uid]));
        assert.deepEqual(disabledUids(authOps), [leaver.uid], 'an account the Confirm button never named was disabled');
        assert.ok(!authOps.some((o) => o.uid === newer.uid), 'nothing at all was done to the account nobody previewed');
        assert.deepEqual(released, [leaver.uid]);
        assert.deepEqual(out.body.disabled, ['X. Gone']);
        assert.deepEqual(out.body.notPreviewed, ['Y. Gone'], 'the admin is told, so they preview again');
        assert.deepEqual(out.body.confirmSkipped, []);
    });

    test('a previewed account that is no longer a leaver is left alone and reported by uid', async () => {
        // Back on the roster since the preview: its account is now a member's, and is never swept.
        const member = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: MEMBER, disabled: false,
            customClaims: { name: MEMBER, member: MEMBER } };
        const { eps, authOps } = build({ existingUsers: [leaver, member] });
        const out = await call(eps.setupRosterAuth, confirmWith([leaver.uid, member.uid, 'uid_deleted_since']));
        assert.deepEqual(disabledUids(authOps), [leaver.uid]);
        assert.deepEqual(out.body.confirmSkipped, [member.uid, 'uid_deleted_since']);
        assert.deepEqual(out.body.notPreviewed, []);
    });

    test('an empty list disables nobody — and says who it left', async () => {
        const { eps, authOps } = build({ existingUsers: [leaver] });
        const out = await call(eps.setupRosterAuth, confirmWith([]));
        assert.deepEqual(disabledUids(authOps), []);
        assert.deepEqual(out.body.notPreviewed, ['X. Gone']);
    });

    test('a malformed list is an empty one, never the old disable-everyone', async () => {
        const { eps, authOps } = build({ existingUsers: [leaver] });
        await call(eps.setupRosterAuth, confirmWith('uid_leaver'));
        assert.deepEqual(disabledUids(authOps), []);
    });

    test('a confirm posted as a Buffer reaches the same sweep (the shared body reader)', async () => {
        const { eps, authOps } = build({ existingUsers: [leaver, newer] });
        const out = await call(eps.setupRosterAuth,
            asAdmin(Buffer.from(JSON.stringify({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [newer.uid] }))));
        assert.deepEqual(disabledUids(authOps), [newer.uid]);
        assert.deepEqual(out.body.notPreviewed, ['X. Gone']);
    });

    // Kept until 24 Dec 2026 for a page cached from before the list existed: it disabled every leaver found, unread.
    test('a confirm WITHOUT the list disables nobody, and names who it left', async () => {
        const { eps, authOps } = build({ existingUsers: [leaver, newer] });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true }));
        assert.deepEqual(disabledUids(authOps), []);
        assert.deepEqual(out.body.notPreviewed, ['X. Gone', 'Y. Gone']);
    });
});

// ── A LEAVER ALREADY DISABLED (sign-in audit D2, Nov 2026) ──────────────────────────────────────
// The sweep releases a leaver's push records as it disables the account. But a phone still holding a
// valid ID token can save its record again in the hour after — the push-record rule cannot see
// `disabled` — and every broadcast reached it again, because the sweep's filter skips a disabled
// account and no later run looked. Every run with the leavers box ticked now releases those records too.
describe('setupRosterAuth releases the push records of leavers already disabled', () => {
    const gone = { uid: 'uid_gone', email: 'x.gone@myb-roster.local', displayName: 'X. Gone', disabled: true,
        customClaims: { name: 'X. Gone', member: 'X. Gone' } };
    const confirmed = () => asAdmin({ removeOrphans: true, confirmOrphanRemoval: true });

    // @guards setup-old-leavers-push-released
    test('a confirmed run releases them, touches nothing else on the account, and lists nobody as newly disabled', async () => {
        const { eps, released, authOps } = build({ existingUsers: [gone] });
        const out = await call(eps.setupRosterAuth, confirmed());
        assert.deepEqual(released, [gone.uid]);
        assert.deepEqual(out.body.disabled, [], 'an account disabled long ago is not news');
        assert.deepEqual(authOps.filter((o) => o.uid === gone.uid), [], 'the disabled account itself was changed');
        assert.equal(out.body.disabledLeaverPushRemoved, 1, 'counted in the answer');
    });

    test('EVERY confirmed run looks again — idempotent, so a record saved since goes too', async () => {
        const { eps, released } = build({ existingUsers: [gone] });
        await call(eps.setupRosterAuth, confirmed());
        await call(eps.setupRosterAuth, confirmed());
        assert.deepEqual(released, [gone.uid, gone.uid]);
    });

    test('never a current member', async () => {
        const member = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: MEMBER, disabled: true,
            customClaims: { name: MEMBER, member: MEMBER } };
        const { eps, released } = build({ existingUsers: [member] });
        await call(eps.setupRosterAuth, confirmed());
        assert.deepEqual(released, [uidFor(MEMBER)],
            'fixture check: the member\'s own release is the re-enable\'s, not the sweep\'s');
    });

    // The page offers a Confirm only while an ENABLED leaver is found, so a release on the confirm alone could not be
    // reached for the last leaver disabled (sign-in audit, 21 Dec 2026).
    test('the preview run releases them too, and still disables nobody', async () => {
        const { eps, released, authOps } = build({ existingUsers: [gone] });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true }));
        assert.deepEqual(released, [gone.uid]);
        assert.equal(out.body.disabledLeaverPushRemoved, 1);
        assert.deepEqual(out.body.orphansToDisable, [], 'there is nothing to confirm');
        assert.deepEqual(authOps.filter((o) => o.uid === gone.uid), []);
    });

    test('without the leavers box it releases nothing, and says no count', async () => {
        const { eps, released } = build({ existingUsers: [gone] });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.deepEqual(released, []);
        assert.ok(!('disabledLeaverPushRemoved' in out.body) && !('leaverPushFailed' in out.body));
    });

    test('a release that fails costs nothing else — the sweep goes on and reports as usual', async () => {
        const leaver = { uid: 'uid_leaver', email: 'y.gone@myb-roster.local', disabled: false };
        const { eps } = build({ existingUsers: [gone, leaver], releaseFail: 'firestore down' });
        const out = await call(eps.setupRosterAuth, asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));
        assert.equal(out.code, 200);
        assert.ok(!out.body.orphanSweepFailed, JSON.stringify(out.body));
        assert.ok(out.body.disabled.some((l) => l.includes('y.gone')), 'the enabled leaver was still disabled');
        assert.equal(out.body.disabledLeaverPushRemoved, 0);
        assert.equal(out.body.leaverPushFailed, 2, 'both failures are counted for the admin');
    });
});

// ── THE TWO SERVER-CONFIG REFUSALS: THE LOCKOUT THAT HAS NO REPAIR PATH ────────────────────────
// `roster-members.json` is GENERATED (`npm run generate:roster-members`), so it can arrive broken without anybody
// editing it by hand: a change to the generator, a bad merge, a regeneration against a half-applied roster.
// `resolveRosterAuthConfig` names the two shapes that matter and `setupRosterAuth` refuses both before it touches an
// account.
// `empty-admin` is the expensive one, because this endpoint is the only thing that can undo its own damage. Run
// against a roster with no admins, `claimsForTier` stamps every account WITHOUT `admin: true` — so huddles,
// circulars, newsletters, the roster collection and the auth collection close to everyone at once, including whoever
// would run the repair. `missing-active-members` is the same class one step earlier: a config that names nobody at
// all.
// Neither branch had a test: the `setupRosterAuth` block only ever built the real, healthy roster, so replacing
// either condition with `if (false)` left both lanes green.
// WHICH ASSERTION CARRIES THE TEETH is not the obvious one. Bypassing either guard does not reach the claim loop with
// a usable config: `resolveRosterAuthConfig` returns an error object with no `processMembers`, so the loop throws and
// the platform reports THAT as a 500 too. The status code proves nothing by itself. What separates a deliberate
// refusal from an unhandled crash is the NAMED message — the line the admin reads and acts on — so that is the
// assertion that fails under mutation, and both were checked.
describe('setupRosterAuth refuses a server roster it cannot trust', () => {
    /** A healthy fixture, so each broken one below differs in exactly ONE field. */
    const HEALTHY = {
        activeMembers: [ADMIN, MEMBER, MANAGER],
        roles: { admin: [ADMIN], manager: [MANAGER] },
    };

    test('a roster with NO admin is refused before any claim is stamped', async () => {
        // Without the refusal every account is re-stamped at the ordinary tier — and the one button
        // that could put admin back is in the collection that just closed.
        const { eps, authOps } = build({
            rosterJson: { ...HEALTHY, roles: { ...HEALTHY.roles, admin: [] } },
        });
        const out = await call(eps.setupRosterAuth, asAdmin({}));

        assert.equal(out.code, 500, 'it refuses rather than proceeding on a config it has judged bad');
        assert.match(String(out.body && out.body.error), /staff list names no admin/,
            'a NAMED refusal, not a generic 500 — see the note above on which half of this bites');
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [],
            'no account was created, claimed or re-claimed on the way to the refusal');
    });

    test('a roster with no activeMembers is refused the same way', async () => {
        // The sibling branch, equally untested. A config naming nobody would otherwise walk an empty
        // list, report a cheerful `{ created: [], skipped: [] }`, and tell the admin the roster is
        // fully provisioned.
        const { eps, authOps } = build({ rosterJson: { ...HEALTHY, activeMembers: [] } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));

        assert.equal(out.code, 500);
        assert.match(String(out.body && out.body.error), /staff list names nobody/);
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), []);
    });

    test('the leaver sweep does not run on a broken config either', async () => {
        // The direction that would be permanent. A config that resolves to nobody makes EVERY
        // existing account an orphan, so a sweep that ran past the refusal would disable the whole
        // project in one press.
        const leaver = { uid: 'uid_leaver', email: 'x.gone@myb-roster.local', disabled: false };
        const { eps, authOps } = build({
            rosterJson: { ...HEALTHY, activeMembers: [] }, existingUsers: [leaver],
        });
        const out = await call(eps.setupRosterAuth,
            asAdmin({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: [leaver.uid] }));

        assert.equal(out.code, 500);
        assert.ok(!authOps.some((o) => o.op === 'updateUser' && o.patch && o.patch.disabled === true),
            'nothing was disabled');
    });

    // THE OTHERS ASK THE SAME QUESTION, and nothing asked it of them: each refusal could be deleted with this
    // file green. Without it the account check would call every colleague a leaver (no name is on the roster to
    // compare with), and a reset or a reset request would throw past its handler.
    for (const [what, rosterJson] of /** @type {Array<[string, any]>} */ ([
        ['no admin', { ...HEALTHY, roles: { ...HEALTHY.roles, admin: [] } }],
        ['no activeMembers', { ...HEALTHY, activeMembers: [] }],
    ])) {
        test(`a roster with ${what} is refused by name on the other six endpoints too, and none reads or changes anything`, async () => {
            const kept = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: MEMBER, disabled: false,
                customClaims: { name: MEMBER, member: MEMBER } };
            for (const [name, req] of /** @type {Array<[string, any]>} */ ([
                ['resetMemberPassword', asAdmin({ member: MEMBER })], ['requestPasswordReset', reqFor(MEMBER)],
                ['getSignInStats', getAsAdmin()], ['getAccountSetupGaps', getAsAdmin()],
                ['issueRecoveryCode', asAdmin({ member: MEMBER })], ['redeemRecoveryCode', reqWith({ member: MEMBER, code: 'AAAA-AAAA-AA', password: 'three brown teapots' })],
            ])) {
                const { eps, authOps, stamps, sends, db } = build({ rosterJson, existingUsers: [kept] });
                const out = await call(eps[name], req);
                assert.equal(out.code, 500, name);
                assert.match(String(out.body && out.body.error), /^The server’s staff list names (no admin|nobody), so nothing was done\./, `${name}: ${JSON.stringify(out.body)}`);
                assert.deepEqual(authOps.filter((o) => o.op !== 'verifyIdToken'), [], `${name} went on to the accounts`);
                assert.deepEqual([stamps, sends, db._dump('resetRequests')], [[], [], {}], name);
            }
        });
    }

    test('a healthy roster in the same fixture shape is accepted', async () => {
        // The guard on the guard: the three refusals above would read identically if the injected
        // roster were simply never being loaded, or if the endpoint had stopped working at all.
        const { eps, authOps } = build({ rosterJson: HEALTHY });
        const out = await call(eps.setupRosterAuth, asAdmin({}));

        assert.equal(out.code, 200);
        const claims = authOps.filter((o) => o.op === 'setCustomUserClaims');
        assert.equal(claims.length, 3, 'all three fixture members were provisioned');
        assert.deepEqual(claims.find((c) => c.uid === uidFor(ADMIN)).claims,
            { admin: true, name: ADMIN, member: ADMIN }, 'from the INJECTED roster, not the real one');
    });
});

// TWO NAMES, ONE LOGIN (sign-in check, 11 Nov 2026). setCustomUserClaims REPLACES every claim, so a
// second roster entry deriving the same address as the first would re-stamp that account under the
// second name — an admin could silently lose admin. The guard keeps the first and reports the second;
// deleting it left this file green.
describe('setupRosterAuth refuses a second roster entry that derives the same login', () => {
    test('the first keeps its account and claims; the second is reported, and touches nothing', async () => {
        const twin = 'L. SPEXAMPLE';   // derives l.spexample@…, the same address as MEMBER
        assert.equal(emailFor(twin), emailFor(MEMBER), 'fixture check: the two names collide');
        const { eps, authOps } = build({ rosterJson: {
            activeMembers: [ADMIN, MEMBER, twin, MANAGER],
            roles: { admin: [ADMIN], manager: [MANAGER] },
        } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.ok(out.body.failed.some((f) => f.startsWith(`${twin} (duplicate login ${emailFor(MEMBER)}`)),
            `the duplicate is reported: ${JSON.stringify(out.body.failed)}`);
        const stamps = authOps.filter((o) => o.op === 'setCustomUserClaims' && o.uid === uidFor(MEMBER));
        assert.equal(stamps.length, 1, 'the shared account is stamped once');
        assert.equal(stamps[0].claims.name, MEMBER, 'and under the FIRST name');
        assert.ok(!JSON.stringify(authOps).includes(twin), 'nothing was created, changed or stamped as the second name');
    });
});

// THE REPORT OF WHO WAS NOT PROVISIONED (test audit, 22 Dec 2026). `failed` is the only place the admin learns
// that a name on the roster has no usable account; three of the lines that fill it had no test.
describe('setupRosterAuth reports the names it could not provision, and carries on with the rest', () => {
    test('roster entries that are not names are reported, and hold nobody else up', async () => {
        const { eps, authOps } = build({ rosterJson: {
            activeMembers: [ADMIN, 42, 'Mononym', '   ', MEMBER], roles: { admin: [ADMIN], manager: [] } } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.deepEqual(out.body.created, [ADMIN, MEMBER]);
        assert.equal(out.body.failed.length, 3, out.body.failed.join(' | '));
        assert.ok(out.body.failed.includes('42') && out.body.failed.includes('   '), out.body.failed.join(' | '));
        assert.ok(out.body.failed.some((f) => f.startsWith('Mononym (invalid: ')), out.body.failed.join(' | '));
        assert.deepEqual(authOps.filter((o) => o.op === 'createUser').map((o) => o.email), [emailFor(ADMIN), emailFor(MEMBER)]);
    });

    test('an account that cannot be created is reported with the reason and gets no claims — the others are made', async () => {
        const { eps, authOps } = build({ authFail: { createUser: emailFor(MEMBER) } });
        const out = await call(eps.setupRosterAuth, asAdmin({}));
        assert.ok(out.body.failed.includes(`${MEMBER} (auth/internal-error)`), out.body.failed.join(' | '));
        assert.ok(!out.body.created.includes(MEMBER));
        assert.equal(out.body.created.length, expectedAccounts() - 1);
        assert.ok(!authOps.some((o) => o.op === 'setCustomUserClaims' && o.claims.name === MEMBER), 'claims were stamped on an account that was never made');
    });
});

test('the module never reaches for a broadcast sender', () => {
    // A static twin of the first case. A refactor could bring in the broadcast sender on a path no behavioural test
    // exercises — an error path, a "no targets" fallback — and finding that out in production is a leak, so the
    // import surface is pinned too.
    // COMMENTS ARE STRIPPED FIRST (v23.62), as `link-designer-rotation-parity` and `card-header-parity` do: naming
    // the forbidden sender is how a module explains why it uses the other one, and this guard fired on the sentence
    // "sendTargetedPush, never fanOutPush" in the reset endpoint's own header. A guard that punishes its own
    // explanation gets satisfied by deleting the explanation, so the code is what it reads.
    // Trailing comments are stripped only where `//` is not preceded by `:`, so a URL in real code survives; the
    // assertion below is the guard on the guard, because a strip that ate the whole file would pass this test while
    // checking nothing.
    // BOTH FILES (Nov 2026): requestPasswordReset — the notice that names a locked-out member — moved to
    // reset-request.js, and a guard left reading only the old home would have gone quietly vacuous.
    for (const file of ['auth-endpoints.js', 'reset-request.js', 'recovery-codes.js']) {
        const raw = readFileSync(new URL(`./functions/${file}`, REPO_ROOT_URL), 'utf8');
        const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(?<!:)\/\/[^\n]*/g, '');
        assert.match(src, /sendTargetedPush\(/,
            `${file}: the stripped source still holds the real call — otherwise this test guards nothing`);
        assert.ok(!/fanOutPush/.test(src),
            `${file} must not reference fanOutPush — these notifications name one person`);
    }
});


// ── getAccountSetupGaps ───────────────────────────────────────────────────────

/**
 * The provisioning audit, driven for real. `summariseAccountGaps` (account-rules.js) is thoroughly tested in
 * roster-parse-helpers.test.mjs, the shape this file exists to distrust: a perfect rule reached with the wrong
 * argument, in the wrong access context, or with its answer discarded. Four properties are WIRING:
 *   · the roster it compares against is the SERVER's, never anything in the request;
 *   · it is a READ, so it must not create, disable or re-claim a single account while looking;
 *   · a non-admin gets nothing — this response carries names, which the sign-in stats deliberately do not;
 *   · the refusal survives the trip, rather than being flattened into "no gaps found".
 * That last is the difference between "nobody needs setting up" and "we could not tell", which the strip on the other
 * end renders identically unless the endpoint keeps them apart.
 */
describe('getAccountSetupGaps — the provisioning audit', () => {
    const { resolveRosterAuthConfig, claimsForTier } = require('./functions/account-rules.js');
    const { nameToEmail } = require('./functions/auth-identity.js');
    const rosterCfg = resolveRosterAuthConfig(SERVER_ROSTER);
    const SETS = {
        adminSet:    new Set(rosterCfg.admin),
        managerSet:  new Set(rosterCfg.manager),
    };
    /** The whole roster, provisioned exactly as Set up accounts would leave it. */
    const fullyProvisioned = () => rosterCfg.processMembers.map((name) => ({
        uid: uidFor(name), email: nameToEmail(name), displayName: name,
        disabled: false, customClaims: claimsForTier(name, SETS),
    }));
    const getReq = (headers = { authorization: 'Bearer tok' }) => ({
        ...reqWith(undefined, headers), method: 'GET',
    });
    const MUTATIONS = AUTH_MUTATIONS;

    test('a fully provisioned roster reports nothing, and refuses nothing', async () => {
        const { eps } = build({ existingUsers: fullyProvisioned() });
        const out = await call(eps.getAccountSetupGaps, getReq());
        assert.equal(out.code, 200);
        assert.deepEqual(out.body, { setUp: [], leavers: [] });
    });

    test('a member with no account comes back BY NAME', async () => {
        // A count the admin cannot act on is worse than none — the name is the deliverable.
        const victim = rosterCfg.processMembers.find((n) => !SETS.adminSet.has(n));
        const { eps } = build({ existingUsers: fullyProvisioned().filter((u) => u.displayName !== victim) });
        /** @type {string[]} */ const logged = [];
        const spies = ['log', 'warn', 'error'].map((k) => mock.method(console, k, (...a) => { logged.push(a.map(String).join(' ')); }));
        const out = await call(eps.getAccountSetupGaps, getReq());
        spies.forEach((s) => s.mock.restore());
        assert.deepEqual(out.body.setUp, [{ name: victim, why: 'no-account' }]);
        assert.ok(logged.some((l) => l.includes('"setUp":1')) && !logged.some((l) => l.includes(victim)), `the log counts, and never names: ${logged}`);
    });

    test('an account with no claim at all comes back as `unstamped`, apart from a wrong tier', async () => {
        // Set up accounts TAKES such an account back (password reset, signed out), so the admin must be
        // able to tell it from a claim fix before pressing the button (sign-in audit).
        const [unstamped, wrongTier] = rosterCfg.processMembers.filter((n) => !SETS.adminSet.has(n));
        const { eps } = build({ existingUsers: fullyProvisioned().map((u) =>
            u.displayName === unstamped ? { ...u, customClaims: undefined }
                : u.displayName === wrongTier ? { ...u, customClaims: { name: wrongTier } } : u) });
        const out = await call(eps.getAccountSetupGaps, getReq());
        assert.deepEqual(new Set(out.body.setUp.map((g) => JSON.stringify(g))),
            new Set([{ name: unstamped, why: 'unstamped' }, { name: wrongTier, why: 'claims' }].map((g) => JSON.stringify(g))));
    });

    test('a leaver still enabled comes back too, in the OTHER group', async () => {
        const { eps } = build({ existingUsers: [...fullyProvisioned(), {
            uid: 'uid_gone', email: 'z.gone@myb-roster.local', displayName: 'Z. Gone',
            disabled: false, customClaims: { name: 'Z. Gone' },
        }] });
        const out = await call(eps.getAccountSetupGaps, getReq());
        assert.deepEqual(out.body.setUp, [], 'a leaver is not something Set up accounts fixes');
        assert.deepEqual(out.body.leavers, ['Z. Gone']);
    });

    test('it compares against the SERVER roster — a request body cannot shrink it', async () => {
        // B4's whole point, and a property of the wiring rather than of either helper: pass a
        // roster in the body and the endpoint must not notice it exists.
        const victim = rosterCfg.processMembers.find((n) => !SETS.adminSet.has(n));
        const { eps } = build({ existingUsers: fullyProvisioned().filter((u) => u.displayName !== victim) });
        const req = { ...getReq(), body: { activeMembers: [], roles: { admin: [ADMIN] } } };
        const out = await call(eps.getAccountSetupGaps, req);
        assert.deepEqual(out.body.setUp, [{ name: victim, why: 'no-account' }]);
    });

    test('it changes NOTHING while it looks', async () => {
        // The read-only property, and the reason it is a property rather than a convention: an
        // audit that quietly repaired what it found would make the gap invisible again, which is
        // the exact state this feature exists to end. Assert on the recorded ops, not on intent.
        const victim = rosterCfg.processMembers.find((n) => !SETS.adminSet.has(n));
        const { eps, authOps, db } = build({ existingUsers: fullyProvisioned().filter((u) => u.displayName !== victim) });
        await call(eps.getAccountSetupGaps, getReq());
        const mutated = authOps.filter((o) => MUTATIONS.includes(o.op));
        assert.deepEqual(mutated, [], 'the audit must not create, disable or re-claim anything');
        assert.deepEqual(db._dump('passwordStatus'), {}, 'and it writes no Firestore either');
    });

    describe('and it is admin-only, because this one carries names', () => {
        // "Nothing is read" is the account list not being asked for (test audit, 22 Dec 2026): with the
        // list read BEFORE the gate, both cases passed on the absent body alone.
        test('no token → 401, and nothing is read', async () => {
            const { eps, authOps } = build({ token: null, existingUsers: fullyProvisioned() });
            const out = await call(eps.getAccountSetupGaps, getReq({}));
            assert.equal(out.code, 401);
            assert.equal(out.body.setUp, undefined);
            assert.equal(authOps.filter((o) => o.op === 'listUsers').length, 0, 'refused before it reads');
        });

        test('a member token → 403, and no account is listed', async () => {
            const { eps, authOps } = build({ token: { name: MEMBER }, existingUsers: fullyProvisioned() });
            const out = await call(eps.getAccountSetupGaps, getReq());
            assert.equal(out.code, 403);
            assert.equal(out.body.setUp, undefined);
            assert.equal(authOps.filter((o) => o.op === 'listUsers').length, 0);
        });

        test('a MANAGER token → 403 as well', async () => {
            // Managers write on members' behalf all day; provisioning is not theirs, and `admin`
            // is checked strictly rather than "is elevated".
            const { eps } = build({ token: { manager: true, name: MANAGER }, existingUsers: fullyProvisioned() });
            assert.equal((await call(eps.getAccountSetupGaps, getReq())).code, 403);
        });

        test('a POST is refused — this endpoint only ever reads', async () => {
            const { eps } = build({ existingUsers: fullyProvisioned() });
            const out = await call(eps.getAccountSetupGaps, asAdmin({}));
            assert.equal(out.code, 405);
        });
    });

    test('a failure reading accounts is a 500 — never “no gaps”', async () => {
        // The clean answer is `{ setUp: [], leavers: [] }`, so an error swallowed into it tells the admin
        // every account is in order at the moment nothing could be read.
        const { eps } = build({ existingUsers: fullyProvisioned(), authFail: { listUsers: 'quota' } });
        const out = await call(eps.getAccountSetupGaps, getReq());
        assert.equal(out.code, 500);
        assert.deepEqual(out.body, { error: 'Could not read account setup state' });
    });

    test('“we could not tell” survives the trip as a refusal, not as “no gaps”', async () => {
        // With no accounts visible the pure rule refuses rather than naming the whole roster. If
        // the handler dropped `refused`, the caller would render a clean bill of health at the one
        // moment the data is least trustworthy.
        const { eps } = build({ existingUsers: [] });
        const out = await call(eps.getAccountSetupGaps, getReq());
        assert.equal(out.code, 200);
        assert.equal(out.body.refused, 'no-accounts-visible');
        assert.deepEqual(out.body.setUp, []);
    });
});


// ── getSignInStats ──────────────────────────────────────────────────────────────────────────────

/**
 * The exact sign-in count, driven for real. It is a read, it returns integers only, and `summariseSignIns` pins its
 * arithmetic next door. What the pure test cannot see is the WIRING:
 *   · the population is the SERVER roster minus the master admin — an allowlist the handler builds — so an account in
 *     the project that is not on the roster (a leaver the sweep missed, anything else created there) changes nothing,
 *     and the master admin never counts;
 *   · it reads EVERY page of accounts, not the first;
 *   · no identity leaves it — the body is integers only, the contract that justified building it rather than a
 *     per-account usage log;
 *   · it is a read and changes nothing, and it is admin-only.
 * Organised by cost. A body that carried an email would turn an aggregate into an attendance record; a count taken
 * from the wrong population is a wrong number on a card that calls itself exact.
 */
describe('getSignInStats — the exact sign-in count', () => {
    const { resolveRosterAuthConfig } = require('./functions/account-rules.js');
    const { nameToEmail } = require('./functions/auth-identity.js');
    const rosterCfg = resolveRosterAuthConfig(SERVER_ROSTER);
    const masterSet = new Set(rosterCfg.master);
    const members = rosterCfg.processMembers.filter((n) => !masterSet.has(n));
    const DAY = 24 * 60 * 60 * 1000;
    const ago = (days) => new Date(Date.now() - days * DAY).toUTCString();
    const account = (name, lastSignIn, extra = {}) => ({
        uid: uidFor(name), email: nameToEmail(name), displayName: name, disabled: false,
        metadata: { lastSignInTime: lastSignIn }, ...extra,
    });
    const getReq = (headers = { authorization: 'Bearer tok' }) => ({ ...reqWith(undefined, headers), method: 'GET' });

    test('it counts the roster, and says nothing about WHO', async () => {
        // Three members in three states, plus everyone else never signed in: the integers,
        // and nothing else — no email, no name, no uid anywhere in the body.
        const [a, b, c] = members;
        const users = members.map((n) => account(n, n === a ? ago(1) : n === b ? ago(10) : n === c ? ago(90) : null));
        const { eps } = build({ existingUsers: users });
        const out = await call(eps.getSignInStats, getReq());
        assert.equal(out.code, 200);
        assert.deepEqual(out.body, { total: members.length, last7: 1, last30: 2, neverSignedIn: members.length - 3,
            active7: 1, active30: 2, notifDevices: 0, notifApple: 0 });
        const body = JSON.stringify(out.body);
        for (const u of users) {
            assert.ok(!body.includes(u.email) && !body.includes(u.displayName) && !body.includes(u.uid),
                `the body must carry no identity — found ${u.displayName}`);
        }
    });

    test('the master admin never counts, however recently they signed in, and another admin does', async () => {
        const users = [...members.map((n) => account(n, null)), ...rosterCfg.master.map((n) => account(n, ago(0)))];
        const { eps } = build({ existingUsers: users });
        const out = await call(eps.getSignInStats, getReq());
        assert.equal(out.body.total, members.length, 'the master admin is left out of the allowlist');
        assert.equal(out.body.last7, 0);
        for (const n of rosterCfg.admin.filter((a) => !masterSet.has(a))) assert.ok(members.includes(n), `premise: ${n} is among those counted`);
    });

    test('an account that is not on the SERVER roster changes nothing', async () => {
        // The v18.97 fix, and why it is an allowlist: a leaver the orphan sweep missed used to
        // inflate both the total and the never-signed-in figure on a card headed "exact".
        const base = members.map((n) => account(n, null));
        const { eps: e1 } = build({ existingUsers: base });
        const { eps: e2 } = build({ existingUsers: [...base,
            { uid: 'uid_gone', email: 'z.gone@myb-roster.local', displayName: 'Z. Gone', disabled: false, metadata: { lastSignInTime: ago(1) } },
            { uid: 'uid_x', email: 'someone@example.com', disabled: false, metadata: { lastSignInTime: null } }] });
        assert.deepEqual((await call(e2.getSignInStats, getReq())).body, (await call(e1.getSignInStats, getReq())).body);
    });

    test('a disabled member is not a provisioned account', async () => {
        const users = members.map((n, i) => account(n, null, i === 0 ? { disabled: true } : {}));
        const { eps } = build({ existingUsers: users });
        assert.equal((await call(eps.getSignInStats, getReq())).body.total, members.length - 1);
    });

    test('it reads EVERY page of accounts, not only the first', async () => {
        // Two accounts a page: a handler that stopped at page one would count two members and
        // report a plausible, small, wrong number.
        const users = members.map((n) => account(n, ago(2)));
        const { eps, authOps } = build({ existingUsers: users, usersPerPage: 2 });
        const out = await call(eps.getSignInStats, getReq());
        assert.equal(out.body.total, members.length);
        assert.equal(out.body.last7, members.length);
        const pages = authOps.filter((o) => o.op === 'listUsers');
        assert.equal(pages.length, Math.ceil(members.length / 2), 'one listUsers call per page');
        assert.equal(pages[0].pageToken, undefined, 'the first page is asked for without a token');
        assert.ok(pages.slice(1).every((p) => typeof p.pageToken === 'string'), 'every later page carries the token it was handed');
    });

    test('it counts the devices notifications reach, leaving out the master admin\u2019s alone, and names none of them', async () => {
        const users = [...members.map((n) => account(n, ago(1))), ...rosterCfg.admin.map((n) => account(n, ago(0)))];
        const [master] = rosterCfg.master, another = rosterCfg.admin.find((n) => !rosterCfg.master.includes(n));
        assert.ok(another, 'premise: an admin who is not the master admin');
        const seed = { pushSubscriptions: {
            s1: { endpoint: 'https://web.push.apple.com/QWERTY', owner: uidFor(members[0]) },
            s2: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', owner: uidFor(members[1]) },
            s3: { endpoint: 'https://fcm.googleapis.com/fcm/send/def' },             // no owner yet: still a device
            s4: { endpoint: 'https://web.push.apple.com/ADMIN', owner: uidFor(master) },  // the master admin's own phone
            s5: { endpoint: 'not a url', owner: uidFor(members[2]) },                // nothing can be sent there
            s6: { endpoint: 'https://fcm.googleapis.com/fcm/send/ghi', owner: uidFor(another) },   // another admin uses the app as staff do
        } };
        const { eps } = build({ existingUsers: users, seed });
        const out = await call(eps.getSignInStats, getReq());
        assert.equal(out.body.notifDevices, 4);
        assert.equal(out.body.notifApple, 1);
        const body = JSON.stringify(out.body);
        assert.ok(!/push\.apple|fcm|QWERTY|ADMIN/.test(body), 'no endpoint leaves the function');
    });

    test('a failed read of the notification records leaves the sign-in figures standing', async () => {
        const { eps, db } = build({ existingUsers: members.map((n) => account(n, ago(1))) });
        const real = db.collection.bind(db);
        db.collection = (name) => name === 'pushSubscriptions'
            ? { select: () => ({ get: async () => { throw Object.assign(new Error('unavailable'), { code: 14 }); } }) }
            : real(name);
        const out = await call(eps.getSignInStats, getReq());
        assert.equal(out.code, 200);
        assert.equal(out.body.total, members.length);
        assert.equal(out.body.active7, members.length);
        assert.equal('notifDevices' in out.body, false, 'absent, never a plausible zero');
    });

    test('it changes NOTHING while it counts', async () => {
        const { eps, authOps, db } = build({ existingUsers: members.map((n) => account(n, ago(1))) });
        await call(eps.getSignInStats, getReq());
        assert.deepEqual(authOps.filter((o) => AUTH_MUTATIONS.includes(o.op)), [], 'no account is created, changed or re-claimed');
        assert.deepEqual(db._dump('passwordStatus'), {}, 'and no Firestore is written');
    });

    test('a failure reading accounts is a 500, never a count of zero', async () => {
        // Zero is a plausible answer on this card ("nobody has signed in"), so a swallowed error that
        // came back as zeros would be read as a fact. The refusal must survive as a refusal.
        const { eps } = build({ existingUsers: members.map((n) => account(n, ago(1))), authFail: { listUsers: 'quota' } });
        const out = await call(eps.getSignInStats, getReq());
        assert.equal(out.code, 500);
        assert.equal(out.body.total, undefined);
    });

    test('a roster entry that is not a name is the endpoint\'s own JSON 500, not an unhandled throw', async () => {
        // `nameToEmail` ran OUTSIDE the try (Nov 2026 review), so a malformed roster-members.json entry
        // threw past the handler and the platform answered in place of it.
        const roster = SERVER_ROSTER;
        const { eps } = build({ existingUsers: members.map((n) => account(n, ago(1))),
            rosterJson: { ...roster, activeMembers: [...roster.activeMembers, 42] } });
        const out = await call(eps.getSignInStats, getReq());
        assert.equal(out.code, 500);
        assert.deepEqual(out.body, { error: 'Could not read sign-in stats' });
    });

    describe('and it is admin-only', () => {
        const users = () => members.map((n) => account(n, ago(1)));
        test('no token → 401, and no account is listed', async () => {
            const { eps, authOps } = build({ token: null, existingUsers: users() });
            const out = await call(eps.getSignInStats, getReq({}));
            assert.equal(out.code, 401);
            assert.equal(out.body.total, undefined);
            assert.equal(authOps.filter((o) => o.op === 'listUsers').length, 0, 'refused before it reads');
        });
        test('a member token → 403, and no account is listed', async () => {
            const { eps, authOps } = build({ token: { name: MEMBER }, existingUsers: users() });
            assert.equal((await call(eps.getSignInStats, getReq())).code, 403);
            assert.equal(authOps.filter((o) => o.op === 'listUsers').length, 0);
        });
        test('a MANAGER token → 403 as well', async () => {
            const { eps } = build({ token: { manager: true, name: MANAGER }, existingUsers: users() });
            assert.equal((await call(eps.getSignInStats, getReq())).code, 403);
        });
        test('a POST is refused — this endpoint only ever reads', async () => {
            const { eps } = build({ existingUsers: users() });
            assert.equal((await call(eps.getSignInStats, asAdmin({}))).code, 405);
        });
    });
});


// ── THE MEMBER IS TOLD THEIR PASSWORD WAS RESET (v23.62, owner request) ─────────────────────────
// Organised by what a wrong answer COSTS; the directions are not symmetrical.
//   · TOO WIDE is a leak and it is permanent. "G. Miller's password was reset" on fifty lock screens cannot be
//     recalled, and the notification rules pose exactly this test — "would I be happy for all 50 staff to read
//     this?". The audience is ONE uid, the one the handler already resolved to write the password, so the assertions
//     pin the uid rather than counting the sends.
//   · TOO LOUD is the other leak: the payload must never carry the new credential. A push renders on a LOCK SCREEN,
//     and this app's default is derived from a surname on the roster, so a body "helpfully" naming it would show the
//     password to whoever picks the phone up.
//   · NOT SENT costs the member an explanation — they are signed out with no idea why — but must never cost them the
//     reset. The credential has already changed when the push is attempted, so a transport failure reported as a
//     failed call would put the admin back in the v21.86 position: told nothing happened about an account now on the
//     surname default.
describe('resetMemberPassword tells the member, and only the member', () => {
    const memberUid = `uid_${emailFor(MEMBER).split('@')[0]}`;

    // @guards reset-tells-the-member
    test('it pushes to the member\'s OWN uid — not the admin, and never everyone', async () => {
        const { eps, sends, keySetups } = build();
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));

        assert.equal(out.code, 200);
        assert.equal(sends.length, 1, 'exactly one send');
        assert.deepEqual(keySetups, [[VAPID_SECRET, VAPID_PUBLIC]], 'set up with this project\'s key pair');
        // An exact list: the account being reset and nothing else — so neither the admin, about their
        // own action, nor a broadcast, which would put "your password was reset" on fifty lock screens.
        assert.deepEqual(sends[0].uids, [memberUid], 'the account being reset, and nothing else');
    });

    test('the payload speaks the design language, says to sign in again, and NEVER carries the new password', async () => {
        // The reset sets the surname default — 'spexample' for this fixture, asserted by value in the
        // block above. A lock screen is a public surface; the member needs to know it CHANGED and
        // where to fix it, never what it changed to — nor the rule for deriving it. The body says a
        // reset signed every device out (AUTH_AND_SESSIONS 23). That settings.html is on the worker's
        // allowlist is sw-asset-check.test.mjs's.
        const { eps, sends } = build();
        await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        const { title, body, tag, url } = sends[0].payload;
        assert.doesNotMatch(`${title} ${body}`, /spexample/i, 'no credential on the lock screen');
        assert.doesNotMatch(`${title} ${body}`, /surname/i, 'nor the rule for deriving it');
        assert.equal(body, 'The admin reset your password. Sign in again, then choose your own.');
        assert.match(title, /^🔑 /, 'the leading feature emoji — the Settings Password card\'s own');
        assert.equal(tag, 'password-reset', 'one stable tag, so a repeat replaces rather than stacks');
        assert.ok(title.length <= 40, `title within the truncation budget (${title.length})`);
        assert.doesNotMatch(`${title} ${body}`, /!/, 'calm and factual — no exclamation marks');
        // The whole address: `/settings\.html$/` passed with the notice opening another origin's page.
        assert.equal(url, 'https://myb-roster.web.app/settings.html', 'lands on Settings, where the Password card lives');
    });

    test('a push that THROWS does not report the reset as failed', async () => {
        // Same rule as the revoke and stamp stages above it: past the password write, this endpoint
        // reports what happened and never "nothing did".
        const { eps, authOps, db } = build({ pushFail: 'push service down' });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));

        assert.equal(out.code, 200, 'the password change is irreversible — it is reported');
        assert.equal(out.body.notified, false, 'and `notified` says plainly that nobody was reached');
        assert.ok(authOps.some((o) => o.op === 'updateUser' && o.patch.password),
            'the password really was rewritten');
        assert.ok(db._dump('passwordStatus')[MEMBER].resetAt, 'and the stamp still ran');
    });

    test('`notified` reports what HAPPENED, not that a send was attempted', async () => {
        // A member with no push subscription is the COMMON case, not an error — sendTargetedPush
        // returns 0 and the admin needs that, because they are then the only route to telling them.
        const { eps: none } = build({ pushAccepts: 0 });
        const off = await call(none.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(off.body.notified, false, 'nobody accepted it');

        const { eps: ok } = build({ pushAccepts: 2 });
        const on = await call(ok.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(on.body.notified, true, 'at least one device took it');
    });

    test('a refused call notifies nobody', async () => {
        // The ordering property the whole file exists for: "refuses with 403" must be
        // indistinguishable from "never happened", and a push is externally visible.
        const { eps, sends } = build({ token: { admin: false, name: MEMBER } });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 403);
        assert.equal(sends.length, 0, 'no notification for a reset that did not happen');
    });
});

// ── A LOST OR STOLEN PHONE (sign-in audit D1, Nov 2026) ─────────────────────────────────────────
// A reset is the remedy for a lost phone, and the reset's own notice — the block above — landed on
// THAT phone's lock screen, while its push record kept it receiving every notice addressed to the
// member. `lostDevice: true` sends no notice and deletes every record the account owns, as a stage of
// its own that never turns the reset into a failure. Without the flag nothing changes.
describe('resetMemberPassword for a lost or stolen phone', () => {
    const memberUid = `uid_${emailFor(MEMBER).split('@')[0]}`;
    const lost = () => asAdmin({ member: MEMBER, lostDevice: true });
    const passwordWrite = (authOps) => authOps.findIndex((o) => o.op === 'updateUser' && o.patch && 'password' in o.patch);

    // @guards reset-lost-phone-not-told
    test('no notice is sent, to anybody', async () => {
        const { eps, sends } = build();
        const out = await call(eps.resetMemberPassword, lost());
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.deepEqual(sends, [], 'the notice would land on the lost phone\'s lock screen');
    });

    // @guards reset-lost-phone-releases-push
    test('every push record the reset account owns goes — after the password, the stamp and the sign-out', async () => {
        const { eps, released, releasedAt, authOps, stamps } = build();
        await call(eps.resetMemberPassword, lost());
        assert.deepEqual(released, [memberUid], 'the records of the account the reset changed, and nobody else\'s');
        const revoke = authOps.findIndex((o) => o.op === 'revokeRefreshTokens');
        assert.ok(stamps[0].at <= passwordWrite(authOps) && passwordWrite(authOps) < revoke, 'fixture check: stamp, password, revoke');
        assert.ok(releasedAt[0] > revoke, 'released before the credential and the sessions were dealt with');
    });

    test('the answer says what happened', async () => {
        const { eps } = build();
        const out = await call(eps.resetMemberPassword, lost());
        assert.deepEqual(out.body, { ok: true, member: MEMBER, revoked: true, notified: false,
            lostDevice: true, pushReleased: 1 });
    });

    test('a release that fails still answers ok — the reset happened — and says so', async () => {
        const { eps, authOps } = build({ releaseFail: 'firestore down' });
        const out = await call(eps.resetMemberPassword, lost());
        assert.equal(out.code, 200, 'the password has changed by then, and nothing may say otherwise');
        assert.equal(out.body.ok, true);
        assert.equal(out.body.pushReleaseFailed, true, 'named, so the admin knows the phone may still be told things');
        assert.ok(!('pushReleased' in out.body), 'and no count is claimed');
        assert.ok(passwordWrite(authOps) >= 0, 'the password really was rewritten');
    });

    test('an account taken back is released too', async () => {
        const outsider = { uid: uidFor(MEMBER), email: emailFor(MEMBER), displayName: 'anything', disabled: false };
        const { eps, released, sends } = build({ existingUsers: [outsider] });
        const out = await call(eps.resetMemberPassword, lost());
        assert.equal(out.body.takenBack, true, 'fixture check: a take-back');
        assert.deepEqual(released, [uidFor(MEMBER)]);
        assert.deepEqual(sends, []);
        assert.equal(out.body.pushReleased, 1);
    });

    test('only the boolean true — a string or a number is an ordinary reset', async () => {
        for (const lostDevice of ['true', 1, {}]) {
            const { eps, sends, released } = build();
            const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER, lostDevice }));
            assert.equal(sends.length, 1, `lostDevice ${JSON.stringify(lostDevice)} silenced the notice`);
            assert.deepEqual(released, [], `lostDevice ${JSON.stringify(lostDevice)} released the push records`);
            assert.ok(!('lostDevice' in out.body) && !('pushReleased' in out.body));
        }
    });

    test('without the flag, the member is told as before and nothing is released', async () => {
        const { eps, sends, released } = build();
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.deepEqual(sends.map((s) => s.uids), [[memberUid]]);
        assert.deepEqual(released, []);
        assert.deepEqual(out.body, { ok: true, member: MEMBER, revoked: true, notified: true });
    });
});

// ── A PASSWORD WRITE THAT THROWS (sign-in audit E1, Nov 2026) ───────────────────────────────────
// resetAt is stamped FIRST (AUTH_AND_SESSIONS 23). When the password write then threw, the generic 500
// left the stamp, so the member was shown back on their surname — Account status "Default", Settings,
// the forced overlay — while their own password still worked. Now a REFUSAL (which proves nothing
// changed) puts the stamp back, and an UNKNOWN outcome keeps it: the safe direction, because a missing
// stamp would let an old device sign itself back in with the surname. account-lifecycle.js has the
// rules; these drive the handler.
describe('resetMemberPassword when the password write throws', () => {
    const OLD = { toMillis: () => NOW - 30 * 24 * 3600 * 1000 };
    const withOldStamp = { passwordStatus: { [MEMBER]: { resetAt: OLD, passwordSetAt: { toMillis: () => NOW - 3600_000 } } } };
    const refused = (code) => ({ authFail: { updateUser: 'refused', updateUserCode: code } });
    const after = (authOps, op) => authOps.filter((o) => o.op === op);

    test('a REFUSED write puts the previous stamp back, and says nothing was changed', async () => {
        const { eps, db, authOps, sends, released } = build({ seed: withOldStamp, ...refused('auth/invalid-password') });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER, lostDevice: true }));
        assert.equal(out.code, 409, JSON.stringify(out.body));
        assert.match(out.body.error, /refused the new password[\s\S]*Nothing was changed\./);
        assert.equal(db._dump('passwordStatus')[MEMBER].resetAt, OLD, 'the member would be shown back on their surname');
        assert.ok(db._dump('passwordStatus')[MEMBER].passwordSetAt, 'and nothing else on the record moved');
        assert.deepEqual(after(authOps, 'revokeRefreshTokens'), [], 'nobody is signed out of a reset that did not happen');
        assert.deepEqual(sends, [], 'nor told of one');
        assert.deepEqual(released, [], 'nor are their push records taken');
    });

    test('a refused write with NO earlier stamp removes the field, rather than leaving one', async () => {
        const { eps, db } = build(refused('auth/invalid-password'));
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 409);
        assert.ok(!('resetAt' in (db._dump('passwordStatus')[MEMBER] || {})), JSON.stringify(db._dump('passwordStatus')));
    });

    test('an account gone by the time of the write is a 404 — the stamp goes back there too', async () => {
        const { eps, db } = build({ seed: withOldStamp, ...refused('auth/user-not-found') });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 404);
        assert.match(out.body.error, /no sign-in account[\s\S]*Nothing was changed\./);
        assert.equal(db._dump('passwordStatus')[MEMBER].resetAt, OLD);
    });

    for (const [what, code] of [['no code at all', undefined], ['a network error', 'app/network-error'],
        ['an unknown service error', 'auth/internal-error'], ['a refusal of the read that follows the write', 'auth/quota-exceeded']]) {
        test(`an UNKNOWN outcome (${what}) KEEPS the stamp, and says trying again is safe`, async () => {
            const { eps, db, authOps, restores } = build({ seed: withOldStamp, authFail: { updateUser: 'lost', updateUserCode: code } });
            const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
            assert.equal(out.code, 500);
            assert.match(out.body.error, /isn’t known whether[\s\S]*Trying again is safe\./);
            assert.notEqual(db._dump('passwordStatus')[MEMBER].resetAt, OLD, 'the stamp was taken back from a password that may have changed');
            assert.deepEqual(restores, [], 'and nothing tried to');
            assert.deepEqual(after(authOps, 'revokeRefreshTokens'), []);
        });
    }

    test('a refusal whose stamp cannot be put back says so — never "nothing was changed"', async () => {
        const { eps, db } = build({ seed: withOldStamp, restoreFail: 'firestore down', ...refused('auth/invalid-password') });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(out.code, 409);
        assert.doesNotMatch(out.body.error, /Nothing was changed/);
        assert.match(out.body.error, /password did not change, but the reset could not be taken off their record/);
        assert.notEqual(db._dump('passwordStatus')[MEMBER].resetAt, OLD);
    });

    test('a write landing between the stamp and its restore wins — the restore is pinned to its own stamp', async () => {
        // The member sets their own password on another device in that moment: putting the old stamp
        // back over THAT would rewrite a record somebody else had just changed. The precondition refuses
        // it, and the answer says what is true.
        const { eps, db, restores } = build({ seed: withOldStamp, ...refused('auth/invalid-password'),
            onPasswordWrite: (d) => d._write('passwordStatus', MEMBER, { passwordSetAt: { toMillis: () => Date.now() } }) });
        const out = await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }));
        assert.equal(restores.length, 1, 'fixture check: the restore was tried');
        assert.ok(restores[0].precondition && restores[0].precondition.lastUpdateTime, 'the restore names the stamp it may undo');
        assert.notEqual(db._dump('passwordStatus')[MEMBER].resetAt, OLD, 'the old stamp went back over a newer write');
        assert.doesNotMatch(out.body.error, /Nothing was changed/);
    });
});

describe('the reset-request kill switch closes the door on the server (whole-app check, 2 Dec 2026)', () => {
    // The documented way to close this public endpoint during an incident had no test: replaced by `if (false)`,
    // every suite stayed green. Built CLOSED, it answers 503, records nothing and tells nobody.
    test('enabled: false → 503, no request recorded, no push', async () => {
        const { sends, db } = build();
        delete require.cache[require.resolve('./functions/reset-request.js')];
        const { buildResetRequestEndpoint } = require('./functions/reset-request.js');
        const { requestPasswordReset } = buildResetRequestEndpoint({
            VAPID_PRIVATE_KEY: { value: () => 'private' }, VAPID_PUBLIC_KEY: 'public',
            STAFF_SITE_URL: 'https://myb-roster.web.app', ADMIN_FUNCTION_ORIGINS: ['https://myb-roster.web.app'],
            enabled: false, resetRequestAnswerFloorMs: 0,
        });
        const out = await call(requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 503);
        assert.equal(sends.length, 0, 'nobody is told');
        assert.equal((await db.collection('resetRequests').doc(MEMBER).get()).exists, false, 'nothing is recorded');
    });

    // THE SWITCH ITSELF (test audit, 22 Dec 2026). The test above hands the endpoint `enabled: false` itself.
    // The break-glass instruction is to flip RESET_REQUESTS_ENABLED in auth-endpoints.js and deploy — and with
    // `enabled: true` written where that constant is handed over, the flip closed nothing and every suite passed.
    // So this loads auth-endpoints.js with that ONE line flipped, exactly as the incident edit would leave it.
    test('flipping RESET_REQUESTS_ENABLED in auth-endpoints.js closes the door, and only that door', async () => {
        const { sends, db } = build();
        const path = require.resolve('./functions/auth-endpoints.js');
        const src = readFileSync(path, 'utf8');
        const ON = 'const RESET_REQUESTS_ENABLED = true;';
        assert.equal(src.split(ON).length - 1, 1, 'fixture check: the switch is where the break-glass notes say it is, and on');
        const Module = require('node:module');
        const flipped = new Module(path, null);
        flipped.filename = path;
        flipped.paths = Module._nodeModulePaths(dirname(path));
        delete require.cache[require.resolve('./functions/reset-request.js')];
        flipped._compile(src.replace(ON, 'const RESET_REQUESTS_ENABLED = false;'), path);
        const eps = flipped.exports.buildAuthEndpoints({ ...ENDPOINT_DEPS, resetRequestAnswerFloorMs: 0 });

        const out = await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.equal(out.code, 503);
        assert.deepEqual(sends, [], 'nobody is told');
        assert.deepEqual(db._dump('resetRequests'), {}, 'nothing is recorded');
        // The admin's own reset is the way through while the door is shut: it must still work.
        assert.equal((await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }))).code, 200);
    });
});

// ── ONE-TIME CODES (functions/recovery-codes.js) — the one PUBLIC endpoint that changes a password: each refusal is asked what it WROTE ──
describe('one-time codes', () => {
    const uid = `uid_${emailFor(MEMBER).split('@')[0]}`;
    const CHOSEN = 'three brown teapots';
    const give = (eps, body = {}) => call(eps.issueRecoveryCode, asAdmin({ member: MEMBER, ...body }));
    const use = (eps, code, body = {}) => call(eps.redeemRecoveryCode, reqWith({ member: MEMBER, code, password: CHOSEN, ...body }));
    const changes = (authOps) => authOps.filter((o) => AUTH_MUTATIONS.includes(o.op));
    const kept = (db, name = MEMBER) => db._dump('recoveryCodes')[name];
    const ago = (ms) => { const at = Date.now() - ms; return { toMillis: () => at }; };   // the clock is read once: twice can be a tick apart
    const wrong = (code) => (code.startsWith('Z') ? 'Y' : 'Z') + code.slice(1);
    /** Its answer, and how long it waited once `begun()`: scrypt is real work, and must not run the pretend clock on. */
    const onPretendClock = async (run, begun) => {
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            let out = /** @type {any} */ (null), ms = 0;
            const started = Date.now();
            run().then((o) => { out = o; });
            while (!out && Date.now() - started < 10_000) {
                await new Promise(setImmediate);
                if (!out && begun()) { mock.timers.tick(10); ms += 10; }
            }
            assert.ok(out, 'never answered');
            return [out, ms];
        } finally { mock.timers.reset(); }
    };
    const queued = (db) => db._dump('resetRequests')[MEMBER]?.codeStopped === true;

    test('the admin gets a code once; the server keeps a hash; nothing else changes until it is used', async () => {
        const { eps, db, authOps, sends, stamps } = build({ seed: { resetRequests: { [MEMBER]: { memberName: MEMBER, count: 2 } } } });
        const before = Date.now();
        const out = await give(eps);
        assert.equal(out.code, 200, JSON.stringify(out.body));
        assert.match(out.body.code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{2}$/);
        assert.deepEqual(Object.keys(out.body).sort(), ['code', 'expiresAt', 'member', 'ok']);
        assert.equal(out.headers['Cache-Control'], 'no-store', 'no browser or proxy keeps an answer that holds a code');
        const life = Date.parse(out.body.expiresAt) - before;
        assert.ok(life >= 24 * 3600_000 && life < 24 * 3600_000 + 60_000, `it lasts a day, not ${life} ms`);
        assert.equal(kept(db).expiresAt.toMillis(), Date.parse(out.body.expiresAt), 'the time the admin is told is the time it ends');
        assert.equal(kept(db).issuedBy, emailFor(ADMIN));
        assert.ok(!JSON.stringify(db._dump('recoveryCodes')).includes(out.body.code.replace(/-/g, '')), 'the code itself was stored');
        assert.deepEqual(changes(authOps), [], 'a code given by mistake must harm nobody');
        assert.deepEqual([sends, stamps], [[], []]);
        assert.deepEqual(db._dump('resetRequests'), {}, 'their request has been answered');
    });

    // A NEW STARTER WHOSE ACCOUNT HAS NOT BEEN SET UP (1 Jan 2027: nothing asked either endpoint). The admin must be sent to the button that fixes it, never told
    // to try again; and the public door must answer that name exactly as it answers a wrong code.
    test('nobody with no account: the admin is told to set it up first, and a code for them is a wrong code like any other', async () => {
        const { eps, db } = build({ authFail: { noAccount: emailFor(MEMBER) } });
        const out = await give(eps);
        assert.deepEqual([out.code, out.body], [404, { error: `There’s no sign-in account for ${MEMBER} yet. Run Set up accounts first.` }]);
        assert.deepEqual(db._dump('recoveryCodes'), {}, 'no code is kept for an account that is not there');
        const there = build(), { code } = (await give(there.eps)).body;
        const refused = await use(there.eps, wrong(code)), nobody = await use(eps, wrong(code));
        assert.deepEqual([nobody.code, nobody.body], [refused.code, refused.body]);
    });

    test('a code is given to a POST alone', async () => {
        const { eps, db } = build();
        assert.equal((await call(eps.issueRecoveryCode, { ...asAdmin({ member: MEMBER }), method: 'GET' })).code, 405);
        assert.deepEqual(db._dump('recoveryCodes'), {});
    });

    // @guards code-spent-first
    test('used, it sets the password they chose, signs the account out, and tells its own devices alone', async () => {
        const said = [];
        const spies = ['log', 'warn', 'error'].map((k) => mock.method(console, k, (...a) => { said.push(a.map(String).join(' ')); }));
        try {
            const { eps, db, authOps, sends } = build();
            const { code } = (await give(eps)).body;
            db._write('resetRequests', MEMBER, { memberName: MEMBER, count: 1 });
            const typed = ` ${code.toLowerCase().replace(/-/g, ' ')} `;
            const out = await use(eps, typed, { password: `  ${CHOSEN} ` });
            assert.deepEqual([out.code, out.body], [200, { ok: true, member: MEMBER, revoked: true, stamped: true }]);
            assert.deepEqual(changes(authOps), [
                { op: 'updateUser', uid, patch: { password: CHOSEN } },   // trimmed, as sign-in trims it
                { op: 'revokeRefreshTokens', uid }]);
            const status = db._dump('passwordStatus')[MEMBER];
            assert.ok(status.passwordSetAt && !status.resetAt, 'else they are asked to choose a password they have just chosen');
            assert.deepEqual(db._dump('resetRequests'), {}, 'they are in, so nobody is waiting');
            assert.deepEqual(sends.map((s) => s.uids), [[uid]], 'the account\'s own devices, and nobody else\'s');
            assert.match(`${sends[0].payload.title} ${sends[0].payload.body}`, /Password changed[\s\S]*one-time code[\s\S]*tell the admin/);
            assert.ok(kept(db).usedAt && !kept(db).hash && !kept(db).salt, 'a spent code keeps no hash');

            const again = await use(eps, code, { password: 'somebody else' });
            assert.deepEqual([again.code, again.body.reason], [403, 'code'], 'a code works once');
            assert.equal(changes(authOps).length, 2, 'and the second use changed nothing');
            const everywhere = JSON.stringify([sends, said, db._dump('recoveryCodes')]);
            for (const secret of [code, code.replace(/-/g, ''), typed.trim(), CHOSEN]) assert.ok(!everywhere.includes(secret), `"${secret}" was logged, stored or pushed`);
            assert.ok(said.some((l) => l.includes(emailFor(ADMIN))), 'which admin gave it is in the log');
        } finally { for (const s of spies) s.mock.restore(); }
    });

    // @guards code-compared
    test('no code, a wrong one, a used one and a late one are answered alike, and change nothing', async () => {
        /** @type {any[]} */ const answers = [];
        for (const state of ['none', 'wrong', 'used', 'late']) {
            const { eps, db, authOps } = build();
            let { code } = (await give(eps)).body;
            if (state === 'none') db._delete('recoveryCodes', MEMBER);
            if (state === 'wrong') code = wrong(code);
            if (state === 'used') db._write('recoveryCodes', MEMBER, { usedAt: { toMillis: () => NOW } });
            if (state === 'late') db._write('recoveryCodes', MEMBER, { expiresAt: ago(1) });
            answers.push(await use(eps, code));
            assert.deepEqual(changes(authOps), [], state);
        }
        for (const a of answers) assert.deepEqual(a, answers[0]);
        assert.equal(answers[0].body.reason, 'code');
    });

    test('a refusal is held to production\'s floor, so its timing says nothing either', async () => {
        const { eps } = build({ answerFloorMs: null });
        const t0 = Date.now();
        assert.equal((await use(eps, 'J7KM-42PX-QT')).code, 403);
        assert.ok(Date.now() - t0 >= 1_900, `answered after ${Date.now() - t0} ms`);
    });

    // @guards code-try-counted
    test('five wrong tries stop the code, right or not, and put the member back in the admin\'s queue', async () => {
        const { eps, db, sends, authOps } = build();
        const { code } = (await give(eps)).body;
        for (let i = 0; i < 4; i++) assert.equal((await use(eps, wrong(code))).code, 403);
        assert.deepEqual(sends, [], 'a few mistypes are nobody\'s business');
        db._write('resetRequests', MEMBER, { memberName: MEMBER, count: 2 });
        await use(eps, wrong(code));
        assert.deepEqual(sends.map((s) => s.uids), [[ADMIN_UID]], 'the admin, once, and only the admin');
        assert.match(sends[0].payload.body, new RegExp(`${MEMBER}’s code stopped after 5 wrong tries`));
        assert.deepEqual([queued(db), db._dump('resetRequests')[MEMBER].count], [true, 2], 'marked, and how often they have asked is kept');
        assert.equal((await use(eps, code)).body.reason, 'code', 'the right code still opened a stopped one');
        assert.equal(sends.length, 1, 'and a stopped code rings nobody again');
        assert.deepEqual(changes(authOps), []);
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        db._write('resetRequests', MEMBER, { requestedAt: { toMillis: () => NOW - 3600_000 } });
        await call(eps.requestPasswordReset, reqFor(MEMBER));
        assert.ok(!('codeStopped' in db._dump('resetRequests')[MEMBER]), 'and when they ask again themselves, the row says so');
        assert.equal((await use(eps, (await give(eps)).body.code)).code, 200, 'a new code starts afresh');
    });

    test('the fifth try is still a try: the right code opens on it', async () => {
        const { eps } = build();
        const { code } = (await give(eps)).body;
        for (let i = 0; i < 4; i++) await use(eps, wrong(code));
        assert.equal((await use(eps, code)).code, 200);
    });

    test('guesses made at the same moment cannot outrun the count, and one code cannot be used twice at once', async () => {
        const guessed = build();
        const { code } = (await give(guessed.eps)).body;
        const all = await Promise.all(Array.from({ length: 12 }, (_, i) => use(guessed.eps, i === 11 ? code : wrong(code))));
        assert.deepEqual([kept(guessed.db).attempts, new Set(all.map((o) => o.body.reason)), changes(guessed.authOps)], [12, new Set(['code']), []], 'every try is on the count before any is checked, so the right one among twelve opens nothing');
        assert.deepEqual([queued(guessed.db), guessed.sends.length], [true, 1], 'a code stopped by a burst, past the fifth and not on it, is still reported');

        const twice = build();
        const good = (await give(twice.eps)).body.code;
        const outs = await Promise.all(['first choice', 'second choice'].map((password) => use(twice.eps, good, { password })));
        assert.deepEqual(outs.map((o) => o.code).sort(), [200, 403]);
        assert.equal(twice.authOps.filter((o) => o.op === 'updateUser').length, 1, 'both set a password');
    });

    test('when the answer to the save that spends the code is lost, the same request is not refused by its own use', async () => {
        const { eps, db } = build();
        const { code } = (await give(eps)).body;
        const plainTx = db.runTransaction;
        db.runTransaction = async (...a) => { await plainTx.apply(db, a); return plainTx.apply(db, a); };
        assert.equal((await use(eps, code)).code, 200);
        assert.equal((await use(eps, code)).body.reason, 'code', 'and it is spent for everybody else');
    });

    test('a slow push cannot hold the fifth refusal past the floor: only a name with a code would be slow', async () => {
        const { eps, db } = build({ pushHangs: true });
        const { code } = (await give(eps)).body;
        for (let i = 0; i < 4; i++) await use(eps, wrong(code));
        const [out, ms] = await onPretendClock(() => use(eps, wrong(code)), () => queued(db));
        assert.equal(out.body.reason, 'code');
        assert.ok(ms < 1_000, `answered after ${ms} ms`);
        assert.ok(queued(db), 'the member is in the queue whatever the push does');
    });

    test('a newer code replaces the one before it', async () => {
        const { eps } = build();
        const first = (await give(eps)).body.code, second = (await give(eps)).body.code;
        assert.equal((await use(eps, first)).code, 403);
        assert.equal((await use(eps, second)).code, 200);
    });

    // @guards code-overtaken
    test('a code ends when the password is set another way: today\'s reset, a lost phone\'s, or the member\'s own change', async () => {
        const early = async (eps, db) => { const { code } = (await give(eps)).body; db._write('recoveryCodes', MEMBER, { issuedAt: ago(1000) }); return code; };
        for (const [why, world, change] of [
            ['reset', {}, (eps) => call(eps.resetMemberPassword, asAdmin({ member: MEMBER }))],
            ['the lost phone\'s new code could not be kept', {}, (eps, db) => { db._write('passwordStatus', MEMBER, { resetAt: ago(0) }); }],
            ['their own change', {}, (eps, db) => { db._write('passwordStatus', MEMBER, { passwordSetAt: ago(0) }); }]]) {
            const { eps, db, authOps } = build(world);
            const code = await early(eps, db);
            await change(eps, db);
            const before = changes(authOps).length;
            assert.equal((await use(eps, code)).body.reason, 'code', why);
            assert.deepEqual([changes(authOps).length, kept(db).attempts], [before, 0], `${why}: there was nothing to try`);
        }
        for (const [why, col, landed] of [['a reset', 'passwordStatus', { resetAt: ago(0) }], ['a newer code', 'recoveryCodes', { hash: 'bb' }],
            ['another use', 'recoveryCodes', { hash: undefined, usedAt: ago(0) }]]) {
            const { eps, db, authOps } = build();
            const code = await early(eps, db);
            const plainTx = db.runTransaction;
            let n = 0;
            db.runTransaction = (...a) => { n++; db._write(col, MEMBER, landed); return plainTx.apply(db, a); };
            assert.equal((await use(eps, code)).body.reason, 'code', why);
            assert.deepEqual([n, changes(authOps)], [1, []], `${why} that lands between the check and the spend`);
        }
        const refused = build({ authFail: { updateUser: 'no', updateUserCode: 'auth/invalid-password' } });
        const still = await early(refused.eps, refused.db);
        assert.equal((await call(refused.eps.resetMemberPassword, asAdmin({ member: MEMBER }))).code, 409);
        assert.equal((await use(refused.eps, still)).body.reason, 'spent', 'a refused reset takes its stamp back, so the code was still good; the password write is what fails in this world');
    });

    test('a slip costs no try, and a name off the roster goes no further', async () => {
        const { eps, db, authOps } = build();
        const { code } = (await give(eps)).body;
        for (const [body, status, reason] of [
            [{ password: 'short' }, 400, 'password'], [{ password: 'Spexample2026' }, 400, 'password'], [{ password: undefined }, 400, 'password'],
            [{ code: code.slice(1) }, 400, 'shape'], [{ code: undefined }, 400, 'shape'],
            [{ member: 'Z. Nobody' }, 404, undefined], [{ member: '' }, 400, undefined]]) {
            const out = await use(eps, code, body);
            assert.deepEqual([out.code, out.body.reason], [status, reason], JSON.stringify(body));
        }
        assert.equal((await call(eps.redeemRecoveryCode, { ...reqWith({ member: MEMBER, code, password: CHOSEN }), method: 'GET' })).code, 405);
        assert.equal(kept(db).attempts, 0);
        assert.deepEqual(changes(authOps), []);
    });

    test('a lost phone is shut out first: stamp, a password nobody knows, signed out, its notices gone — then the code', async () => {
        const { eps, db, authOps, stamps, released, releasedAt, sends } = build();
        const out = await give(eps, { lostDevice: true });
        assert.deepEqual({ ...out.body, code: '', expiresAt: '' }, { ok: true, member: MEMBER, code: '', expiresAt: '', lostDevice: true, revoked: true, pushReleased: 1 });
        const [write, revoke] = changes(authOps);
        assert.deepEqual([write.op, write.uid, revoke.op, revoke.uid], ['updateUser', uid, 'revokeRefreshTokens', uid]);
        assert.ok(write.patch.password.length >= 40 && !/spexample/i.test(write.patch.password), 'the phone could still sign in with the surname');
        assert.ok(stamps[0].at <= authOps.indexOf(write), 'the stamp lands before the password moves');
        assert.deepEqual([released, releasedAt[0] > authOps.indexOf(revoke)], [[uid], true]);
        assert.deepEqual(sends, [], 'a notice would light up the lost phone');
        assert.ok(!JSON.stringify(out.body).includes(write.patch.password));
        assert.equal((await use(eps, out.body.code)).code, 200);
        const { passwordSetAt, resetAt } = db._dump('passwordStatus')[MEMBER];
        assert.ok(passwordSetAt.toMillis() >= resetAt.toMillis(), 'and they are on their own password again');
        for (const lostDevice of ['true', 1]) {
            const plain = build();
            assert.ok(!('lostDevice' in (await give(plain.eps, { lostDevice })).body), 'only the boolean');
            assert.deepEqual(changes(plain.authOps), []);
        }
    });

    // @guards code-lost-phone-shut-out
    test('a lost phone that could not be shut out gets no code; one that was, says so even when the code is not kept', async () => {
        for (const [o, status] of [[{ stampFail: 'down' }, 503], [{ authFail: { updateUser: 'no', updateUserCode: 'auth/invalid-password' } }, 409], [{ authFail: { updateUser: 'lost' } }, 500]]) {
            const { eps, db } = build(o);
            const out = await give(eps, { lostDevice: true });
            assert.deepEqual([out.code, kept(db), out.body.code], [status, undefined, undefined], JSON.stringify(o));
        }
        const partly = await give(build({ authFail: { revokeRefreshTokens: 'x' }, releaseFail: 'x' }).eps, { lostDevice: true });
        assert.deepEqual([partly.code, partly.body.revoked, partly.body.pushReleaseFailed, 'pushReleased' in partly.body], [200, false, true, false]);
        const lost = build({ codeSaveFail: 'down' });
        assert.match((await give(lost.eps, { lostDevice: true })).body.error, /phone is signed out[\s\S]*Try again/);
        const plain = await give(build({ codeSaveFail: 'down' }).eps);
        assert.deepEqual([plain.code, /password has not changed/.test(plain.body.error)], [503, true]);
    });

    test('no code for an account it could not open, or a name it does not know — and none is used on one', async () => {
        const account = (over) => ({ existingUsers: [{ uid, email: emailFor(MEMBER), disabled: false, customClaims: { member: MEMBER, name: MEMBER }, ...over }] });
        for (const [why, world, status] of [
            ['disabled', account({ disabled: true }), 409], ['registered outside the app', account({ customClaims: undefined }), 409],
            ['another member\'s', account({ customClaims: { member: MEMBER2, name: MEMBER2 } }), 409],
            ['Auth is down', { authFail: { getUserByEmail: emailFor(MEMBER) } }, 503]]) {
            const { eps, db, authOps } = build(world);
            const out = await give(eps, { lostDevice: true });
            assert.deepEqual([out.code, kept(db), changes(authOps)], [status, undefined, []], why);
        }
        const unknown = build();
        assert.equal((await give(unknown.eps, { member: 'Z. Nobody' })).code, 404);
        assert.equal((await give(unknown.eps, { member: '' })).code, 400);
        assert.deepEqual(unknown.db._dump('recoveryCodes'), {});

        for (const since of [{ disabled: true }, { customClaims: undefined }, { customClaims: { member: MEMBER2, name: MEMBER2 } }]) {
            const { eps, db, users, authOps, sends } = build(account({}));
            const { code } = (await give(eps)).body;
            Object.assign(users.get(emailFor(MEMBER)), since);
            assert.deepEqual([(await use(eps, wrong(code))).body.reason, (await use(eps, code)).body.reason], ['code', 'account'], 'only the right code learns the account is shut');
            assert.deepEqual([kept(db).usedAt, changes(authOps)], [undefined, []], 'an account that changed after its code was given: nothing is opened, or spent');
            for (let i = 0; i < 3; i++) await use(eps, wrong(code));
            assert.deepEqual([kept(db).attempts, db._dump('resetRequests'), sends], [5, {}, []], 'a row saying Reset, for an account a reset is refused on');
        }
    });

    test('a manager, and somebody with no sign-in, cannot give a code', async () => {
        for (const [token, status] of [[{ manager: true, name: MANAGER, member: MANAGER }, 403], [{ name: MEMBER, member: MEMBER }, 403], [null, 401]]) {
            const { eps, db, authOps } = build({ token });
            assert.equal((await give(eps, { lostDevice: true })).code, status);
            assert.deepEqual([db._dump('recoveryCodes'), changes(authOps)], [{}, []]);
        }
    });

    test('a password the service refused says so; one nobody can vouch for says that; the code is spent either way', async () => {
        for (const [updateUserCode, status, reason] of [['auth/invalid-password', 409, 'spent'], [undefined, 500, 'unconfirmed']]) {
            const { eps, db, authOps, stamps, sends } = build({ authFail: { updateUser: 'x', updateUserCode } });
            const { code } = (await give(eps)).body;
            const out = await use(eps, code);
            assert.deepEqual([out.code, out.body.reason], [status, reason]);
            assert.ok(kept(db).usedAt, 'it could be used again to overwrite what just landed');
            assert.deepEqual([stamps, sends, authOps.filter((o) => o.op === 'revokeRefreshTokens')], [[], [], []], 'nothing is claimed about a password that may not have changed');
        }
        const down = build({ authFail: { getUserByEmail: emailFor(MEMBER) } });
        assert.deepEqual([(await use(down.eps, 'J7KM-42PX-QT')).body.reason, down.db._dump('recoveryCodes')], ['trouble', {}]);
    });

    test('once the password has changed, nothing that follows can say it did not', async () => {
        const { eps, db } = build({ authFail: { revokeRefreshTokens: 'x' }, stampFail: 'x', pushFail: 'x' });
        db._write('resetRequests', MEMBER, { memberName: MEMBER });
        const { code } = (await give(eps)).body;
        const out = await use(eps, code);
        assert.deepEqual([out.code, out.body], [200, { ok: true, member: MEMBER, revoked: false, stamped: false }]);
    });

    test('nor can a service that never answers', async () => {
        const { eps, db, authOps } = build({ pushHangs: true });
        const { code } = (await give(eps)).body;
        const plain = db.collection;
        db.collection = (name) => { const c = plain(name); return name === 'passwordStatus' ? { ...c, doc: (id) => ({ ...c.doc(id), set: () => new Promise(() => {}) }) } : c; };
        const [out, ms] = await onPretendClock(() => use(eps, code), () => authOps.some((o) => o.op === 'updateUser'));
        assert.deepEqual([out.code, out.body.revoked, out.body.stamped], [200, true, false]);
        assert.ok(ms < 30_000, `answered after ${ms} ms, and the function is stopped at 60 s`);
    });

    test('RECOVERY_CODES_ENABLED = false stops codes being given and used, and leaves the admin reset', async () => {
        const { db, authOps } = build();
        const path = require.resolve('./functions/auth-endpoints.js');
        const src = readFileSync(path, 'utf8');
        const ON = 'const RECOVERY_CODES_ENABLED = true;';
        assert.equal(src.split(ON).length - 1, 1, 'fixture check: the switch is where the notes say, and on');
        const Module = require('node:module');
        const flipped = Object.assign(new Module(path, null), { filename: path, paths: Module._nodeModulePaths(dirname(path)) });
        flipped._compile(src.replace(ON, 'const RECOVERY_CODES_ENABLED = false;'), path);
        const eps = flipped.exports.buildAuthEndpoints({ ...ENDPOINT_DEPS, recoveryRefusalFloorMs: 0 });
        assert.equal((await give(eps, { lostDevice: true })).code, 503);
        assert.deepEqual([(await use(eps, 'J7KM-42PX-QT')).body.reason, db._dump('recoveryCodes'), changes(authOps)], ['closed', {}, []]);
        assert.equal((await call(eps.resetMemberPassword, asAdmin({ member: MEMBER }))).code, 200);
    });
});

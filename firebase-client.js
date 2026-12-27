// @ts-check
/**
 * firebase-client.js — Single source of truth for Firebase initialisation.
 *
 * Every page that uses Firebase imports from here, so the config and the SDK version live in one place and one `db`
 * is shared. The Firestore operations are re-exported: callers never import from the CDN directly.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { initializeFirestore, getFirestore, persistentLocalCache, collection, query, where, orderBy, limit, getDocs, getDocsFromCache, getDoc, getDocFromCache, getDocFromServer, addDoc, setDoc, deleteDoc, doc, serverTimestamp, writeBatch, runTransaction, onSnapshot, increment, updateDoc, deleteField, FieldPath, waitForPendingWrites } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
// firebase-storage (~30 kB) is loaded on demand by `_getStorageSdk()`: only operations.html uploads files.
import { initializeAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, setPersistence, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { runWithClaimRetry, runWatchedClaimRetry, abandonOnSignOut, runGatedWrite, trackBackgroundWrite, ownWritesSent, ownWritesSentFor } from './claim-retry.js';
import { buildAnalyticsClient, refuseCachedRead } from './analytics-client.js';
import { APP_VERSION } from './roster-data.js';

const firebaseConfig = {
    apiKey:            'AIzaSyBxB7eJ9LKkL5U9I9-IjNOVE_1RNeRGZWM',
    authDomain:        'myb-roster.firebaseapp.com',
    projectId:         'myb-roster',
    storageBucket:     'myb-roster.firebasestorage.app',
    messagingSenderId: '532910998075',
    appId:             '1:532910998075:web:b8360ba6a582554481921e'
};

const app = initializeApp(firebaseConfig);

/**
 * Shared Firestore instance. persistentLocalCache stores query results in IndexedDB, so a repeat visit shows
 * last-seen data at once. iOS Private Browsing exposes `indexedDB` but can still fail at init, hence the fallback to
 * the memory cache.
 */
/** @type {import('firebase/firestore').Firestore} */
let db;
try {
    db = initializeFirestore(app, { localCache: persistentLocalCache() });
} catch (err) {
    console.warn('[Firebase] Persistent cache unavailable; using memory cache:', err);
    // Not a second initializeFirestore(): the first may have registered an instance before throwing, and it would
    // throw "Firestore has already been started".
    db = getFirestore(app);
}
export { db };

export {
    // queries
    collection, query, where, orderBy, limit,
    // reads
    // getDocsFromCache reads ONLY the local cache: no network and no rule evaluation, so the calendar can paint
    // before an auth SESSION exists (AUTH_AND_SESSIONS.md → "The two-phase load (E1)") — but not before Auth has
    // initialised (CALENDAR_DATA.md 10). REJECTS on a miss.
    getDocs, getDocsFromCache, getDoc, onSnapshot,
    // writes. No page takes `setDoc` from here; the signed-in e2e lane does
    setDoc, deleteDoc, doc, serverTimestamp, writeBatch, runTransaction,
};

/** Firestore collection names. Import these, never a bare string literal. */
export const COLLECTIONS = {
    huddles:           'huddles',
    circulars:         'circulars',
    newsletters:       'newsletters',
    pushSubscriptions: 'pushSubscriptions',
    staffContact:      'staffContact',
    passwordStatus:    'passwordStatus',
    clientErrors:      'clientErrors',
    overrides:         'overrides',
    analytics:         'analytics',
    resetRequests:     'resetRequests',
    alUploads:         'alUploads',
    alAllowances:      'alAllowances',
    leaveMoves:        'leaveMoves',
};

// In storage-utils.js so Node can test them (this module loads the SDK from gstatic). Openers call
// resolveDocumentOpenUrl, which applies the .docx wrap.
import { isSafeStorageUrl, isDocxUpload, resolveDocumentOpenUrl, legacyDocPath, versionedDocPath, uploadMimeType } from './storage-utils.js';
import { fetchWithTimeout, serverError } from './fetch-timeout.js';
import { requestSignedDocumentUrl } from './document-url.js';
import { functionUrl } from './function-url.js';
export { isSafeStorageUrl, resolveDocumentOpenUrl };

// ---- Firebase Authentication ----

/**
 * Shared Firebase Auth instance — `initializeAuth`, NOT `getAuth`. `getAuth` adds the popup/redirect resolver, which
 * on mobile and Safari the SDK AWAITS before restoring the user, loading `apis.google.com` and a `firebaseapp.com`
 * iframe — up to 30s on a dead connection, ahead of every `authReady`, save and Calendar decision. This app never
 * uses a popup or redirect. The persistence list is `getAuth`'s own, in its order.
 */
export const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});

/**
 * Persistence for a MEMBER identity: IndexedDB (longest-lived) → localStorage → sessionStorage. The fallbacks are
 * real: on iPhones an IndexedDB read can fail (WebKit closes connections in hidden pages). They do not help with
 * Safari's seven-day rule, which deletes all of a tab's storage together (KNOWN_LIMITATIONS → "One interaction to
 * expect on iOS").
 * TOTAL FAILURE IS NOT SUCCESS: it rejects if no mode took. Boot catches that (`authBootstrap`).
 * @returns {Promise<'indexeddb'|'local'|'session'>} the mode that took
 */
function _setMemberPersistence() {
    return setPersistence(auth, indexedDBLocalPersistence).then(() => /** @type {const} */ ('indexeddb'))
        .catch(() => setPersistence(auth, browserLocalPersistence).then(() => /** @type {const} */ ('local')))
        .catch(() => setPersistence(auth, browserSessionPersistence).then(() => /** @type {const} */ ('session')))
        .catch(/** @param {unknown} err */ err => {
            console.warn('[Auth] persistence setup failed:', err);
            throw err instanceof Error ? err : new Error('no persistence mode could be established');
        });
}

// The one restore bound (8s), shared with session.js and login-overlay.js.
import { AUTH_RESTORE_TIMEOUT_MS } from './silent-sign-in.js';

/**
 * The FIRST auth emission (the persisted-user restore), bounded at 8s; null on timeout. The app's one such
 * subscription. **It bounds the emission, NOT `authReady`**: Auth's initialisation includes the stored user's
 * `accounts:lookup`, and `setPersistence` queues behind it, so `authReady` settles when the lookup does — up to the
 * SDK's 30s API timeout.
 * @returns {Promise<any>}
 */
function _firstAuthUserAtBoot() {
    return new Promise(resolve => {
        /** @type {null | (() => void)} */
        let unsub       = null;
        let settled     = false;
        let detachEarly = false;   // the listener fired before onAuthStateChanged returned
        // Safe even if the listener ever fires synchronously: every page's boot awaits this promise.
        const detach = () => {
            if (unsub) { try { unsub(); } catch { /* already gone */ } unsub = null; }
            else detachEarly = true;
        };
        /** @type {ReturnType<typeof setTimeout>|undefined} */
        let timer;
        const finish = (/** @type {import('firebase/auth').User|null} */ u) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            detach();
            resolve(u || null);
        };
        timer = setTimeout(() => finish(null), AUTH_RESTORE_TIMEOUT_MS);
        try { unsub = onAuthStateChanged(auth, (/** @type {import('firebase/auth').User|null} */ u) => finish(u)); }
        catch { finish(null); }
        if (detachEarly) detach();
    });
}

// BOOT MUST NOT INHERIT THE STRICTER POLICY. Every page awaits this, mostly without a catch, so a rejection from
// `_setMemberPersistence` would blank the app over a rare storage failure. An in-memory session still works for the
// current tab.
//
// The restore comes before setting persistence, at no cost: setPersistence queues behind it anyway, and MIGRATES the
// current user between stores.
//
// ONE BOOT AUTHORITY: "who did this browser restore?" is answered ONCE, here, for `currentUserAfterBoot`,
// session.js's `restoreFirstAuthUser` and calendar-access.js. Separate subscriptions with their own timeouts would
// COMPOUND when the auth layer is wedged.
/** @type {Promise<{ user: any, persistence: 'indexeddb'|'local'|'session'|'none' }>} */
export const authBootstrap = (async () => {
    let user = await _firstAuthUserAtBoot();
    // A TIMED-OUT emission is not "nobody signed in": setPersistence below waits for the restore anyway, so read the
    // answer once that has happened.
    if (!user) { try { await auth.authStateReady(); } catch { /* nobody restored */ } user = auth.currentUser; }
    return { user, persistence: await _setMemberPersistence() };
})().catch(() => ({ user: null, persistence: /** @type {const} */ ('none') }));

// Awaited before signing in: persistence must be set before the token is written, or iOS may drop the session.
export const authReady = authBootstrap.then(b => b.persistence);

/**
 * Who is signed in, once the one boot restore has had its chance? Use this rather than subscribing to
 * `onAuthStateChanged` for a first emission.
 *
 * **It returns ground truth (`auth.currentUser`), not the boot snapshot**: the remembered user could have signed out
 * since boot.
 *
 * Still bounded, because a storage layer that never answers must not hold a page for ever. The bound does not STACK:
 * the first caller pays the wait, the rest find it settled.
 * @param {number} [timeoutMs] how long to wait before answering from whatever is there; a caller with its own
 *   deadline passes its remaining budget
 * @returns {Promise<any>} the signed-in user, or null
 */
export async function currentUserAfterBoot(timeoutMs = AUTH_RESTORE_TIMEOUT_MS) {
    if (auth.currentUser) return auth.currentUser;          // already known — no wait at all
    let timer;
    try {
        await Promise.race([
            authBootstrap,
            new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); }),
        ]);
    } catch { /* the bootstrap never rejects; a future change must not make this throw */ }
    finally { clearTimeout(timer); }
    return auth.currentUser || null;
}

export { signInWithEmailAndPassword, signOut, onAuthStateChanged };

/**
 * Run a Firestore thunk (read OR write), self-healing a stale-claim `permission-denied` once (AUTH_AND_SESSIONS.md →
 * "Write isolation (B0–B3)"; the reason and the decision: claim-retry.js). Writes go through `writeWithClaimRetry`
 * below; reads call this directly.
 *
 * IMPORTANT: a write thunk must BUILD AND COMMIT a fresh batch each call — a `WriteBatch` cannot be re-committed,
 * even after a failure. Any other error, or a second refusal, reaches the caller's catch.
 * @template T
 * @param {() => Promise<T>} fn  re-runnable; its return value passes through
 * @returns {Promise<T>}
 */
export async function withClaimRetry(fn) {
    // Each attempt is watched for the account going (Firestore never settles its commit), but not the token refresh
    // between them: runWatchedClaimRetry says why.
    return runWatchedClaimRetry(fn, {
        retryCode: 'permission-denied',
        hasUser: () => !!auth.currentUser,
        refresh: () => /** @type {import('firebase/auth').User} */ (auth.currentUser).getIdToken(true),
        uid: auth.currentUser?.uid,
        currentUid: () => auth.currentUser?.uid,   // the retry only as the account that asked
        watch: cb => onAuthStateChanged(auth, cb),
    });
}

/**
 * withClaimRetry for WRITES: after an unconfirmed write no new one starts until reload (`runGatedWrite`). @template T
 * @param {() => Promise<T>} fn @returns {Promise<T>}
 */
export function writeWithClaimRetry(fn) { return runGatedWrite(() => withClaimRetry(fn)); }
/**
 * Whether this device's WHOLE queue of writes reaches the server within `ms`. No page calls it (a checked save asks
 * `whenOwnWritesSentFor`): it is the e2e suite's drain check.
 * @param {number} [ms]
 */
export const whenOwnWritesSent = (ms) => ownWritesSent(() => waitForPendingWrites(db), ms);
/**
 * For a checked save that knows its documents: true when none of `refs` has this account's own write still queued.
 * Online the records are asked FIRST, so another account's leftover write, which the SDK's whole-queue wait never
 * sees past, holds up nothing (claim-retry.js → `ownWritesSentFor`).
 * @param {Iterable<any>} refs  every document the save writes or deletes
 * @param {number} [ms]
 */
export const whenOwnWritesSentFor = (refs, ms) => ownWritesSentFor(() => waitForPendingWrites(db), getDocFromCache, refs, ms,
    { online: () => globalThis.navigator?.onLine !== false });

// A READ THE OFFLINE CACHE ANSWERED IS A FAILED LOAD for the admin reads below: painted as current, it says "✓ No
// outstanding requests". ONE copy, `refuseCachedRead` (analytics-client.js), which argues it.

/**
 * `uploadBytes`, self-healing a stale-claim `storage/unauthorized` once. Uploads hit Storage BEFORE any Firestore
 * write, so a stale token would fail before the Firestore-side retry could run. The versioned storageRef is stable,
 * so the retry re-attempts the same object.
 * @param {(ref:any, data:any, meta:any)=>Promise<any>} uploadBytes  the lazily-loaded SDK fn
 * @param {import('firebase/storage').StorageReference} storageRef @param {Blob} file
 * @param {import('firebase/storage').UploadMetadata} metadata
 */
async function _uploadBytesWithClaimRetry(uploadBytes, storageRef, file, metadata) {
    return runWithClaimRetry(() => uploadBytes(storageRef, file, metadata), {
        retryCode: 'storage/unauthorized',
        hasUser: () => !!auth.currentUser,
        refresh: () => /** @type {import('firebase/auth').User} */ (auth.currentUser).getIdToken(true),
        uid: auth.currentUser?.uid,
        currentUid: () => auth.currentUser?.uid,   // never retried as another account
    });
}

// Pure and unit-testable in auth-identity.js, re-exported for session.js.
import { normaliseSurname, nameToEmail, resetAtFromRestDoc, isRestCredentialRejection, isRestThrottled } from './auth-identity.js';
import { buildPasswordClient } from './own-password.js';
import { buildAccountCalls } from './account-calls.js';
import { resolveUploadCommit } from './upload-commit.js';
import { pruneOldDocs } from './doc-retention.js';
import { buildDocumentClient } from './documents-client.js';
export { normaliseSurname, nameToEmail };

// ---- Firebase Storage ----
// Loaded on the first upload; the promise is cached so concurrent uploads share one fetch.
/** @type {Promise<import('./documents-client.js').StorageSdk>|null} */
let _storagePromise = null;
function _getStorageSdk() {
    if (!_storagePromise) {
        _storagePromise = import('https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js')
            .then(({ getStorage, ref, uploadBytes, getDownloadURL, deleteObject }) =>
                ({ storage: getStorage(app), ref, uploadBytes, getDownloadURL, deleteObject }))
            // Reset on rejection: otherwise ONE transient CDN failure is memoised, and every later upload fails until
            // a full reload.
            .catch(err => { _storagePromise = null; throw err; });
    }
    return _storagePromise;
}

// ---- The three date-keyed document collections ----
// The upload SEQUENCE lives in documents-client.js, which takes every handle as an argument so Node can replay it.
const _docs = buildDocumentClient({
    db, collections: COLLECTIONS,
    fs: {
        doc, getDoc, getDocFromServer, setDoc, collection, query, where, orderBy, limit,
        getDocs, onSnapshot, runTransaction, serverTimestamp,
    },
    getStorageSdk: _getStorageSdk,
    uploadBytesWithClaimRetry: _uploadBytesWithClaimRetry,
    utils: { isDocxUpload, uploadMimeType, legacyDocPath, versionedDocPath },
    resolveUploadCommit, pruneOldDocs,
    guardCommit: (/** @type {Promise<any>} */ p) => abandonOnSignOut(p, { uid: auth.currentUser?.uid, watch: cb => onAuthStateChanged(auth, cb) }),
});

export const uploadHuddle            = _docs.uploadHuddle;
export const uploadCircular          = _docs.uploadCircular;
export const uploadNewsletter        = _docs.uploadNewsletter;
export const getLatestCircular       = _docs.getLatestCircular;
export const getLatestNewsletter     = _docs.getLatestNewsletter;
export const getLatestHuddle         = _docs.getLatestHuddle;
export const getHuddleFiledOn        = _docs.getHuddleFiledOn;
export const subscribeToLatestHuddle = _docs.subscribeToLatestHuddle;

// ---- Push Notification Subscriptions ----

/**
 * A short stable document ID for a push endpoint URL: SHA-256, first 20 hex characters.
 * @param {string} endpoint
 * @returns {Promise<string>}
 */
async function endpointId(endpoint) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
}

/**
 * A getKey() buffer as URL-safe base64. The spread is safe: these keys are at most 65 bytes. @param {ArrayBuffer}
 * buffer
 */
function keyToBase64(buffer) {
    return btoa(String.fromCharCode(...new Uint8Array(buffer)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * The signed-in uid, or null — what `savePushSubscription` stamps as `owner`. notif.js compares it with the uid it
 * last saved under, so a device that changes hands re-saves at once.
 */
export function currentAuthUid() { return auth.currentUser?.uid ?? null; }

/**
 * Save a browser PushSubscription so the Cloud Functions can send to it. Overwrites this device's previous one.
 * @param {PushSubscription} subscription
 */
export async function savePushSubscription(subscription) {
    const p256dh = subscription.getKey('p256dh');
    // Not `auth`: that would shadow the module's Firebase `auth`.
    const authKey = subscription.getKey('auth');
    if (!p256dh || !authKey) {
        // Some browsers give no keys. THROW, never return: a silent skip would leave the bell "on" for ever with NO
        // server record. notif.js's subscribe rolls the browser subscription back on this.
        console.warn('[pushSubscriptions] subscription missing p256dh/auth keys — not saved');
        throw new Error('push/subscription-missing-keys');
    }
    const id = await endpointId(subscription.endpoint);
    /** @type {Record<string, any>} */
    const data = {
        endpoint:     subscription.endpoint,
        keys: {
            p256dh: keyToBase64(p256dh),
            auth:   keyToBase64(authKey),
        },
        subscribedAt: serverTimestamp(),
    };
    // The owner's uid, so only THIS identity can delete the record. Omitted, not null, when signed out (the rules
    // refuse that write anyway).
    const owner = auth.currentUser?.uid;
    if (owner) data.owner = owner;
    // Bounded by the account, or a sign-out leaves the bell on "Enabling…".
    await abandonOnSignOut(setDoc(doc(db, COLLECTIONS.pushSubscriptions, id), data), { uid: owner, watch: cb => onAuthStateChanged(auth, cb) });
}

/**
 * Remove a push subscription from Firestore.
 * @param {string} endpoint
 */
export async function deletePushSubscription(endpoint) {
    if (!endpoint) return;
    // NO OWNER, NO DELETE: the rule would refuse it, after a round trip a sign-out's 1.5s time-box may not have.
    // `releaseDevicePush` then drops the BROWSER subscription instead.
    const u = auth.currentUser;
    if (!u || u.isAnonymous) throw Object.assign(new Error('push/no-owner-session'), { code: 'push/no-owner-session' });
    const id = await endpointId(endpoint);
    await deleteDoc(doc(db, COLLECTIONS.pushSubscriptions, id));
}

// ---- Staff Contact ----

/**
 * A staff member's contact record; null if there is none.
 * @param {string} memberName
 * @returns {Promise<{memberName: string, workEmail: string, updatedAt?: import('firebase/firestore').Timestamp, pending: boolean}|null>}
 */
export async function getStaffContact(memberName) {
    const snap = await getDoc(doc(db, COLLECTIONS.staffContact, memberName));
    if (!snap.exists()) return null;
    // The rules hold a staffContact record to these fields (`hasOnly`), which the SDK cannot know. `pending`: an address
    // saved on this device that the server has not taken yet.
    const data = /** @type {{memberName: string, workEmail: string, updatedAt?: import('firebase/firestore').Timestamp}} */ (snap.data());
    return { ...data, pending: !!snap.metadata?.hasPendingWrites };
}

/**
 * Save a staff member's work email: by the member (settings.html) or an admin on their behalf (operations.html).
 * @param {string} memberName
 * @param {string} workEmail
 * @returns {Promise<void>}
 */
export async function saveStaffContact(memberName, workEmail) {
    await writeWithClaimRetry(() => setDoc(doc(db, COLLECTIONS.staffContact, memberName), {
        memberName,
        workEmail,
        updatedAt: serverTimestamp(),
    }, { merge: true }));
}

/**
 * Delete a staff member's contact record (the member or the admin, per the rules).
 * @param {string} memberName
 * @returns {Promise<void>}
 */
export async function deleteStaffContact(memberName) {
    await writeWithClaimRetry(() => deleteDoc(doc(db, COLLECTIONS.staffContact, memberName)));
}

/**
 * Every staff contact record (admin-only, enforced by the rules).
 * @returns {Promise<Array<{memberName: string, workEmail: string}>>}
 */
export async function getAllStaffContacts() {
    const snap = refuseCachedRead(await getDocs(collection(db, COLLECTIONS.staffContact)));
    return snap.docs.map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d =>
        /** @type {{memberName: string, workEmail: string}} */ (d.data()));
}

// ---- Password migration status (AUTH_AND_SESSIONS.md → "Password migration status") ----
// `passwordStatus/{memberName}`. `resetAt` is written ONLY by Cloud Functions, wherever they put an account on the
// surname default; `passwordSetAt` by the member's own client after a successful updatePassword. SEPARATE from
// staffContact so the security-sensitive resetAt never shares a member-writable doc.

/**
 * Read a member's password-migration record (the member or the admin). A `passwordSetAt` not yet confirmed reads as
 * its local ESTIMATE, not null: null would tell a member who had just chosen a password they were on their surname.
 *
 * `refuseCached`: for the forced set-password overlay (password-force.js), which BLOCKS on the answer. Offline, this
 * device's copy may still say "surname" after the member chose a password on another device, so a cached answer is
 * refused as `unavailable` and the overlay fails open. Settings' chip only paints, so it keeps the cached answer.
 * @param {string} memberName
 * @param {{ refuseCached?: boolean }} [opts]
 * @returns {Promise<{ resetAt?: any, passwordSetAt?: any } | null>}
 */
export async function getPasswordStatus(memberName, { refuseCached = false } = {}) {
    const read = await getDoc(doc(db, COLLECTIONS.passwordStatus, memberName));
    const snap = refuseCached ? refuseCachedRead(read) : read;
    return snap.exists() ? snap.data({ serverTimestamps: 'estimate' }) : null;
}

/**
 * The member's last admin reset, asked BEFORE the app signs in: asked after, the SDK has already announced and stored
 * the user, so the Calendar would grant a lost phone first. This signs in over the Identity Toolkit REST API (a token
 * the SDK never sees, stores or announces) and reads `passwordStatus/{name}` over Firestore REST with it.
 * @param {string} email
 * @param {string} password   the surname default the silent path is about to try
 * @param {string} memberName
 * @param {number} timeoutMs  for the two requests together
 * @returns {Promise<number|null|'credential'|'throttled'>} ms (0 = never reset); null = could not be confirmed;
 *   'credential' = the sign-in was REFUSED (`isRestCredentialRejection`) — the caller STOPS there, without the SDK
 *   sign-in, and remembers it (session.js); 'throttled' = Google's rate limit, which the caller does NOT retry
 */
export async function probeResetAtMs(email, password, memberName, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    const left = () => Math.max(1, deadline - Date.now());
    try {
        const r = await fetchWithTimeout(
            `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseConfig.apiKey}`,
            { method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email, password, returnSecureToken: true }) }, left());
        const body = await r.json().catch(() => null);
        if (isRestCredentialRejection(r.status, body)) return 'credential';
        if (isRestThrottled(r.status, body)) return 'throttled';
        const token = r.ok ? body?.idToken : null;
        if (!token) return null;
        const d = await fetchWithTimeout(
            `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${COLLECTIONS.passwordStatus}/${encodeURIComponent(memberName)}`,
            { headers: { Authorization: `Bearer ${token}` } }, left());
        return resetAtFromRestDoc(d.status, await d.json().catch(() => null));
    } catch { return null; }
}

/**
 * Mark the member's own account as migrated, right after a successful `updatePassword`. `merge` preserves the
 * server's `resetAt`; the rules let ONLY `passwordSetAt` change and pin it to request.time, so a wrong device clock
 * cannot fake its order against `resetAt`.
 * @param {string} memberName
 * @returns {Promise<void>}
 */
export async function savePasswordSetAt(memberName) {
    await writeWithClaimRetry(() => setDoc(doc(db, COLLECTIONS.passwordStatus, memberName), {
        passwordSetAt: serverTimestamp(),
    }, { merge: true }));
}

/**
 * Every password-status record (admin-only, enforced by the rules).
 * @returns {Promise<Array<{ memberName: string, resetAt?: any, passwordSetAt?: any }>>}
 */
export async function getAllPasswordStatus() {
    const snap = refuseCachedRead(await getDocs(collection(db, COLLECTIONS.passwordStatus)));
    // The id AFTER the spread, as in getResetRequests: what the rules bind must win.
    return snap.docs.map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => ({ ...d.data(), memberName: d.id }));
}

// ---- The member's OWN password (own-password.js) ----
// Built once with every handle injected, so the rules run in Node.
const _ownPassword = buildPasswordClient({ auth, reauthenticateWithCredential, EmailAuthProvider, updatePassword, savePasswordSetAt, trackBackgroundWrite });
export const reauthenticateWithPassword = _ownPassword.reauthenticateWithPassword;
export const changeOwnPassword          = _ownPassword.changeOwnPassword;

// ---- The account endpoints (account-calls.js) ----
const _accountCalls = buildAccountCalls({ auth });
export const resetMemberPassword  = _accountCalls.resetMemberPassword;
export const issueRecoveryCode    = _accountCalls.issueRecoveryCode;
export const redeemRecoveryCode   = _accountCalls.redeemRecoveryCode;
export const getAccountSetupGaps  = _accountCalls.getAccountSetupGaps;
export const requestPasswordReset = _accountCalls.requestPasswordReset;

/**
 * A SHORT-LIVED url for the latest Huddle / Circular / Newsletter, or `null` to use the stored one. The RULE is
 * `document-url.js`; this adds the current user's ID token.
 * @param {'huddle'|'circular'|'newsletter'} kind
 * @returns {Promise<import('./document-url.js').SignedDocumentUrl|null>}  url + expiry + the signed file's type
 */
export async function fetchSignedDocumentUrl(kind) {
    const user = auth.currentUser;
    // No session, no ID token: the request could only 401, so a signed-out visitor is spared the round trip.
    if (!user) return null;
    return requestSignedDocumentUrl(kind, () => user.getIdToken());
}

const SIGN_IN_STATS_URL = functionUrl('getSignInStats');

/**
 * How many distinct accounts have signed in, and are still in use (admin only, enforced server-side). Exact, unlike
 * `getUsageStats`'s per-device figure: `last7`/`last30` count sign-ins; `active7`/`active30` the later of a sign-in
 * and a token refresh, so a member who stays signed in still counts. `notifDevices`/`notifApple` count push
 * subscriptions, and are absent when that read failed. Integers only; no identity is returned.
 * @returns {Promise<{ total: number, last7: number, last30: number, neverSignedIn: number,
 *   active7: number, active30: number, notifDevices?: number, notifApple?: number }>}
 */
export async function getSignInStats() {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    const { token } = await user.getIdTokenResult(/* forceRefresh */ true);
    // A READ, so a timeout may say plainly that it failed. 65s clears the 60s server ceiling.
    const r = await fetchWithTimeout(SIGN_IN_STATS_URL, {
        method:  'GET',
        headers: { 'Authorization': `Bearer ${token}` },
    }, 65_000);
    if (!r.ok) throw serverError(r.status, await r.text());
    return r.json();
}

/**
 * One `resetRequests` record, as the server (requestPasswordReset) writes it; `memberName` is the document id.
 * @typedef {{memberName: string, requestedAt?: import('firebase/firestore').Timestamp, count?: number, provisioned?: boolean, disabled?: boolean, codeStopped?: boolean}} ResetRequest
 */

/**
 * All outstanding password-reset requests, newest first (admin only, enforced by the rules).
 * @returns {Promise<ResetRequest[]>}
 */
export async function getResetRequests() {
    const snap = refuseCachedRead(await getDocs(collection(db, COLLECTIONS.resetRequests)));
    return snap.docs
        // memberName AFTER the spread: the doc ID is what the rules bound, so it must win over a differing field, or
        // Clear deletes a document that is not there, which Firestore reports as success.
        .map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => /** @type {ResetRequest} */ ({ ...d.data(), memberName: d.id }))
        .sort((/** @type {ResetRequest} */ a, /** @type {ResetRequest} */ b) =>
            (b.requestedAt?.toMillis?.() ?? 0) - (a.requestedAt?.toMillis?.() ?? 0));
}

/**
 * Clear one request once the admin has actioned it (admin-only, per the rules).
 * @param {string} memberName
 * @returns {Promise<void>}
 */
export async function clearResetRequest(memberName) {
    await writeWithClaimRetry(() => deleteDoc(doc(db, COLLECTIONS.resetRequests, memberName)));
}

/**
 * THE CLOCK A CLEAN-UP DELETES BY: when this session's ID token was issued, by the token service's clock and never this
 * device's, which a wrong date would have delete live records. No user, no token or no readable time → null: delete nothing.
 * @returns {Promise<number|null>}
 */
export async function trustedNow() {
    try {
        const at = Date.parse((await auth.currentUser?.getIdTokenResult())?.issuedAtTime ?? '');
        return Number.isFinite(at) ? at : null;
    } catch { return null; }
}

// ---- The error log and the usage/speed counters ----
// The I/O lives in analytics-client.js, whose header has the two properties every function there keeps.
const _analytics = buildAnalyticsClient({
    db, collections: COLLECTIONS,
    fs: {
        doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, collection, query, where, limit,
        serverTimestamp, increment, deleteField, FieldPath,
    },
    writeWithClaimRetry, appVersion: APP_VERSION,
    trustedNow,
});

export const logClientError      = _analytics.logClientError;
export const getClientErrors     = _analytics.getClientErrors;
export const resolveClientError  = _analytics.resolveClientError;
export const recordPageView      = _analytics.recordPageView;
export const recordActiveAccount = _analytics.recordActiveAccount;
export const recordPerfSample    = _analytics.recordPerfSample;
export const getPerfStats        = _analytics.getPerfStats;
export const getUsageStats       = _analytics.getUsageStats;

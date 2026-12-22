// @ts-check
/**
 * firebase-client.js — Single source of truth for Firebase initialisation.
 *
 * Every page that uses Firebase imports from here, so the project config and the SDK version each live in one
 * place, and Firebase is initialised once with one shared `db`. The Firestore operation functions are
 * re-exported, so callers never import from the CDN directly.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { initializeFirestore, getFirestore, persistentLocalCache, collection, query, where, orderBy, limit, getDocs, getDocsFromCache, getDoc, getDocFromCache, getDocFromServer, addDoc, setDoc, deleteDoc, doc, serverTimestamp, writeBatch, runTransaction, onSnapshot, increment, updateDoc, deleteField, FieldPath, waitForPendingWrites } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
// firebase-storage (~30 kB) is dynamically imported via `_getStorageSdk()` (handed to documents-client.js) —
// only operations.html uploads files.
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
 * Shared Firestore database instance. persistentLocalCache stores query results in IndexedDB, so the app
 * shows last-seen data instantly on repeat visits while the network catches up.
 *
 * iOS Safari Private Browsing exposes `indexedDB` but operations may still fail at init time, so fall back to
 * the default memory cache rather than breaking the whole app.
 */
/** @type {import('firebase/firestore').Firestore} */
let db;
try {
    db = initializeFirestore(app, { localCache: persistentLocalCache() });
} catch (err) {
    console.warn('[Firebase] Persistent cache unavailable; using memory cache:', err);
    // getFirestore() returns the instance initializeFirestore may already have registered before throwing; a
    // second initializeFirestore() would throw "Firestore has already been started".
    db = getFirestore(app);
}
export { db };

// Re-export Firestore operation functions so callers import from one place.
export {
    // queries
    collection, query, where, orderBy, limit,
    // reads
    // getDocsFromCache reads ONLY the persistent local cache: no network and no (server-side) rule
    // evaluation. That lets the calendar paint before an auth SESSION exists (AUTH_AND_SESSIONS.md → "The
    // two-phase load (E1)") — but not before Auth has initialised, which for a stored user is after
    // `accounts:lookup` (CALENDAR_DATA.md 10). REJECTS on a miss.
    // getDocFromCache is the single-document form, for the Link Designer store's offline consult: offline,
    // plain getDoc rejects alike for a document the cache KNOWS was deleted and one it never held; this
    // resolves a recorded deletion as not existing, and REJECTS a miss.
    getDocs, getDocsFromCache, getDoc, getDocFromCache, onSnapshot,
    // writes
    addDoc, setDoc, deleteDoc, doc, serverTimestamp, writeBatch, runTransaction,
    // `deleteField` for the Link Designer soft-delete RESTORE, a merge write clearing deletedAt/deletedBy:
    // it leaves the rest untouched, where a full setDoc would replace patterns with whatever the restoring
    // device holds.
    deleteField,
};

/** Firestore collection name constants — single source of truth. Import these
 *  instead of bare string literals to prevent silent typos across modules. */
export const COLLECTIONS = {
    huddles:           'huddles',
    circulars:         'circulars',
    newsletters:       'newsletters',
    pushSubscriptions: 'pushSubscriptions',
    staffContact:      'staffContact',
    passwordStatus:    'passwordStatus',
    clientErrors:      'clientErrors',
    overrides:         'overrides',
    linkDesigns:       'linkDesigns',
    linkTargetSets:    'linkTargetSets',
    analytics:         'analytics',
    resetRequests:     'resetRequests',
    alUploads:         'alUploads',
    alAllowances:      'alAllowances',
    leaveMoves:        'leaveMoves',
};

// isSafeStorageUrl + isDocxUpload live in the pure, import-free storage-utils.js so they are unit-testable
// (this module can't be imported in Node — it pulls the SDK from gstatic). isSafeStorageUrl and
// resolveDocumentOpenUrl are re-exported; the openers call resolveDocumentOpenUrl, which applies the .docx
// wrap.
import { isSafeStorageUrl, isDocxUpload, resolveDocumentOpenUrl, legacyDocPath, versionedDocPath, uploadMimeType } from './storage-utils.js';
import { fetchWithTimeout } from './fetch-timeout.js';
import { requestSignedDocumentUrl } from './document-url.js';
import { functionUrl } from './function-url.js';
export { isSafeStorageUrl, resolveDocumentOpenUrl };

// ---- Firebase Authentication ----

/**
 * Shared Firebase Auth instance — `initializeAuth`, NOT `getAuth`. `getAuth` adds the popup/redirect
 * resolver, which on mobile, Safari and iOS the SDK initialises proactively and AWAITS before restoring the
 * user (auth 1.13.6: `_shouldInitProactively`) — loading `apis.google.com` and a `firebaseapp.com` iframe, up
 * to 30s on a dead connection, ahead of every `authReady`, Admin save and Calendar decision. This app never
 * uses a popup or redirect. The persistence list is `getAuth`'s own, in its order.
 */
export const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});

/**
 * Explicit persistence chain for a MEMBER identity: IndexedDB (longest-lived) → localStorage →
 * sessionStorage. On iPhones an IndexedDB read can fail (WebKit closes IndexedDB connections in hidden
 * pages), so the fallbacks are real. Safari's seven-day rule is NOT that case: it deletes all of a tab's
 * storage together, these fallbacks included (KNOWN_LIMITATIONS → "One interaction to expect on iOS").
 * @returns {Promise<'indexeddb'|'local'|'session'>} the mode that took; rejects if none did
 */
function _setMemberPersistence() {
    // THE RESULT IS OBSERVABLE, AND TOTAL FAILURE IS NOT SUCCESS. Resolves with the mode that
    // took; rejects if none did. A member login can tolerate an in-memory session, so boot catches the
    // rejection (`authBootstrap`).
    return setPersistence(auth, indexedDBLocalPersistence).then(() => /** @type {const} */ ('indexeddb'))
        .catch(() => setPersistence(auth, browserLocalPersistence).then(() => /** @type {const} */ ('local')))
        .catch(() => setPersistence(auth, browserSessionPersistence).then(() => /** @type {const} */ ('session')))
        .catch(/** @param {unknown} err */ err => {
            console.warn('[Auth] persistence setup failed:', err);
            throw err instanceof Error ? err : new Error('no persistence mode could be established');
        });
}

// The one restore bound (8s), shared with session.js and login-core.js — silent-sign-in.js says why it lives there.
import { AUTH_RESTORE_TIMEOUT_MS } from './silent-sign-in.js';

/**
 * Resolve the FIRST auth emission (the persisted-user restore), bounded at 8s; null on timeout. The app's one
 * such subscription: session.js's `restoreFirstAuthUser` awaits it via `currentUserAfterBoot`. **It bounds
 * the emission, NOT `authReady`** (measured on the browser SDK build): Auth's initialisation includes the
 * stored user's `accounts:lookup`, and `setPersistence` queues behind it — so `authReady` settles when the
 * lookup does, up to the SDK's 30s API timeout.
 *  @returns {Promise<any>}
 */
function _firstAuthUserAtBoot() {
    return new Promise(resolve => {
        /** @type {null | (() => void)} */
        let unsub       = null;
        let settled     = false;
        let detachEarly = false;   // the listener fired before onAuthStateChanged returned
        // A TDZ-safe detach: Firebase does not emit synchronously, but a shape that would throw if
        // it ever did does not belong on the one promise every page's boot awaits.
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

// BOOT MUST NOT INHERIT THE STRICTER POLICY. `_setMemberPersistence` rejects when no mode could be
// established, but this promise is awaited at boot by every page, mostly without a catch — propagating would
// turn a rare storage failure into an unhandled rejection and a blank app. An in-memory session still works
// for the current tab.
//
// The boot waits for the restore before setting persistence — at no cost, since setPersistence already queues
// behind the SDK's initialisation, which IS the restore. (`setPersistence` MIGRATES the current user between
// stores.)
//
// ONE BOOT AUTHORITY: "who did this browser restore?" is answered ONCE, here — the restored user AND their
// persistence, consumed by `currentUserAfterBoot`, session.js's `restoreFirstAuthUser` and
// calendar-access.js. Separate subscriptions with their own timeouts COMPOUNDED in the degraded case (one
// wedged auth layer held the access decision ~12.5s). `authReady` still yields the mode, derived from this.
/** @type {Promise<{ user: any, persistence: 'indexeddb'|'local'|'session'|'none' }>} */
export const authBootstrap = (async () => {
    let user = await _firstAuthUserAtBoot();
    // A TIMED-OUT emission is not "nobody signed in": setPersistence below waits for the restore
    // anyway, then migrates whoever it restored, so the answer is read once that has happened.
    if (!user) { try { await auth.authStateReady(); } catch { /* nobody restored */ } user = auth.currentUser; }
    return { user, persistence: await _setMemberPersistence() };
})().catch(() => ({ user: null, persistence: /** @type {const} */ ('none') }));

// Awaited before signing in, so persistence is configured before the auth token is written
// (otherwise iOS may drop the session).
export const authReady = authBootstrap.then(b => b.persistence);

/**
 * Who is signed in, once the one boot restore has had its chance? The shared replacement for "subscribe to
 * `onAuthStateChanged` and wait for the first emission".
 *
 * **It returns ground truth, not the boot snapshot** — the reason it is safe to share. `authBootstrap`'s
 * remembered user could have signed out since boot, and callers (`ensureFirebaseSession`,
 * `operations-account-setup.js`) would then believe a session exists. Firebase sets `currentUser` before it
 * notifies listeners, so reading it after the bootstrap loses nothing.
 *
 * Still bounded, because `setPersistence` sits inside the bootstrap and a storage layer that never answers
 * must not hold a page for ever. The bound does not STACK: the first caller pays the wait, the rest find it
 * settled.
 * @param {number} [timeoutMs] how long to wait for the boot restore before answering from whatever
 *        is there. Callers with a deadline of their own pass their remaining budget.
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

// Re-export auth operations so callers import from one place.
export { signInWithEmailAndPassword, signOut, onAuthStateChanged };

/**
 * Run a Firestore thunk (read OR write), self-healing a stale-claim `permission-denied` once
 * (AUTH_AND_SESSIONS.md → "Write isolation (B0–B3)"). Writes go through `writeWithClaimRetry` below (this,
 * behind the write gate); reads — the Operations cards among them — call this directly.
 *
 * Why: a freshly-provisioned or claim-changed MANAGER can hold a token minted *before* their `manager` claim
 * existed (tokens refresh ~hourly), and the per-member override-isolation rule rejects their on-behalf write
 * until it does. One forced refresh + one retry picks up the claim at once, rather than telling them to "sign
 * out and back in".
 *
 * IMPORTANT: pass a thunk that BUILDS AND COMMITS a fresh batch each call — a `WriteBatch` cannot be
 * re-committed after `commit()` (even a failed one), so the retry must reconstruct it. Whatever the thunk
 * returns is passed straight through.
 *
 * Fail-safe: only `permission-denied` with a live user is retried, at most once; any other error (offline, a
 * genuinely unauthorised token) is re-thrown, so a truly forbidden write still reaches the caller's catch.
 * @template T
 * @param {() => Promise<T>} fn  The read/write thunk; re-runnable (a write thunk must build a FRESH
 *   batch each call — a committed WriteBatch can't be re-committed). Its return value passes through.
 * @returns {Promise<T>}
 */
export async function withClaimRetry(fn) {
    // The retry DECISION and WHERE the sign-out watch sits are the pure runWatchedClaimRetry in
    // claim-retry.js (claim-retry.test.mjs). Each attempt is watched by abandonOnSignOut, which stops waiting
    // on an account that has gone (whose commit Firestore never settles — "stuck on Saving…") — but not the
    // token refresh between them: a refused refresh signs the account out after the server has ALREADY
    // refused the write, which is not a write of unknown outcome (claim-retry.js says why).
    return runWatchedClaimRetry(fn, {
        retryCode: 'permission-denied',
        hasUser: () => !!auth.currentUser,
        refresh: () => /** @type {import('firebase/auth').User} */ (auth.currentUser).getIdToken(true),
        uid: auth.currentUser?.uid,
        currentUid: () => auth.currentUser?.uid,   // the retry only as the account that asked (claim-retry.js)
        watch: cb => onAuthStateChanged(auth, cb),
    });
}

/** withClaimRetry for WRITES, through `runGatedWrite` (claim-retry.js): after an unconfirmed
 *  write no new one starts until reload. @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
export function writeWithClaimRetry(fn) { return runGatedWrite(() => withClaimRetry(fn)); }
/**
 * Whether this device's WHOLE queue of writes reaches the server within `ms` (claim-retry.js →
 * ownWritesSent). No page calls it — a checked save asks `whenOwnWritesSentFor`; it is the e2e suite's drain
 * check (e2e/signed-in.spec.js). @param {number} [ms]
 */
export const whenOwnWritesSent = (ms) => ownWritesSent(() => waitForPendingWrites(db), ms);
/**
 * For a checked save that knows its documents (claim-retry.js → `ownWritesSentFor`): true when none of
 * `refs` has this account's own write still queued. Online the records are asked FIRST, so another
 * account's leftover write — which the SDK's whole-queue wait never sees past — holds up nothing.
 * @param {Iterable<any>} refs  every document the save writes or deletes
 * @param {number} [ms]
 */
export const whenOwnWritesSentFor = (refs, ms) => ownWritesSentFor(() => waitForPendingWrites(db), getDocFromCache, refs, ms,
    { online: () => globalThis.navigator?.onLine !== false });

// A READ THE OFFLINE CACHE ANSWERED IS A FAILED LOAD — for the admin reads below, which Operations painted as
// current offline ("✓ No outstanding requests", "0/51"). ONE copy, `refuseCachedRead` (analytics-client.js),
// with the argument and why it throws `unavailable`.

/**
 * Run a Storage `uploadBytes`, self-healing a stale-claim `storage/unauthorized` once — the Storage-side
 * mirror of {@link writeWithClaimRetry}. Document uploads hit Storage BEFORE any Firestore write, so a
 * just-re-provisioned admin's stale token would fail before the Firestore-side retry could run. Only
 * `storage/unauthorized` with a live user, at most once; anything else is re-thrown. The versioned storageRef
 * is stable, so the retry re-attempts the same object.
 * @param {(ref:any, data:any, meta:any)=>Promise<any>} uploadBytes  the lazily-loaded SDK fn
 * @param {import('firebase/storage').StorageReference} storageRef @param {Blob} file
 * @param {import('firebase/storage').UploadMetadata} metadata
 */
async function _uploadBytesWithClaimRetry(uploadBytes, storageRef, file, metadata) {
    // Storage-side mirror of withClaimRetry — same pure runner, keyed on `storage/unauthorized`.
    return runWithClaimRetry(() => uploadBytes(storageRef, file, metadata), {
        retryCode: 'storage/unauthorized',
        hasUser: () => !!auth.currentUser,
        refresh: () => /** @type {import('firebase/auth').User} */ (auth.currentUser).getIdToken(true),
        uid: auth.currentUser?.uid,
        currentUid: () => auth.currentUser?.uid,   // never retried as another account (claim-retry.js)
    });
}

// normaliseSurname + nameToEmail live in the pure, import-free auth-identity.js (unit-testable), re-exported
// here for existing importers (session.js). The deliberate functions/roster-parse-helpers.js duplicate is
// held to it by surname-parity.test.mjs.
import { normaliseSurname, nameToEmail, resetAtFromRestDoc, isRestCredentialRejection, isRestThrottled } from './auth-identity.js';
import { buildPasswordClient } from './own-password.js';
import { buildAccountCalls } from './account-calls.js';
import { resolveUploadCommit } from './upload-commit.js';
import { pruneOldDocs } from './doc-retention.js';
import { buildDocumentClient } from './documents-client.js';
export { normaliseSurname, nameToEmail };

// ---- Firebase Storage ----
// Loaded lazily on the first upload, cached as a module-level promise so concurrent uploads share one fetch.
/** @type {Promise<import('./documents-client.js').StorageSdk>|null} */
let _storagePromise = null;
function _getStorageSdk() {
    if (!_storagePromise) {
        _storagePromise = import('https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js')
            .then(({ getStorage, ref, uploadBytes, getDownloadURL, deleteObject }) =>
                ({ storage: getStorage(app), ref, uploadBytes, getDownloadURL, deleteObject }))
            // Reset on rejection: a rejected promise is truthy, so ONE transient CDN failure would be
            // memoised for ever — every later upload failing instantly until a full reload.
            .catch(err => { _storagePromise = null; throw err; });
    }
    return _storagePromise;
}

// ---- The three date-keyed document collections ----
// Huddle · Circular · Newsletter. The upload SEQUENCE lives in documents-client.js, which takes every
// Firebase handle as an argument so it can be replayed in Node; its header has why.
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
 * Derive a short stable Firestore document ID from a push endpoint URL: SHA-256 to a fixed-length 20-char hex
 * string.
 * @param {string} endpoint
 * @returns {Promise<string>}
 */
async function endpointId(endpoint) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
}

/**
 * Converts an ArrayBuffer from getKey() into a URL-safe base64 string for Firestore. The spread is safe:
 * VAPID keys are ≤65 bytes (p256dh) and 16 bytes (auth).
 */
/** @param {ArrayBuffer} buffer */
function keyToBase64(buffer) {
    return btoa(String.fromCharCode(...new Uint8Array(buffer)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/** The signed-in Firebase uid, or null — what `savePushSubscription` stamps as `owner`. notif.js
 *  compares it with the uid it last saved under, so a device that changes hands re-saves at once. */
export function currentAuthUid() { return auth.currentUser?.uid ?? null; }

/**
 * Save a browser PushSubscription to Firestore so the Cloud Functions can fan out notifications. Overwrites
 * any previous subscription for this device (same endpoint).
 * @param {PushSubscription} subscription
 */
export async function savePushSubscription(subscription) {
    const p256dh = subscription.getKey('p256dh');
    // Named authKey (not `auth`) so it can't shadow the module-level Firebase `auth` instance —
    // a future claim check added here would otherwise silently read this 16-byte key buffer.
    const authKey = subscription.getKey('auth');
    if (!p256dh || !authKey) {
        // Partially-initialised subscription — keys absent on some browsers. THROW rather than silently
        // returning: a silent skip let the caller mark the device "subscribed" with NO server record, so the
        // bell showed "on" for ever with no pushes. The caller (notif.js subscribe) rolls back the browser
        // subscription on this throw.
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
    // Stamp the owner (Firebase Auth uid) so only THIS identity can delete the subscription (F-SEC-5 / A5).
    // Optional in the rules for backward-compat, so omitted only in the (rule-rejected) unauthenticated case
    // rather than written as null.
    const owner = auth.currentUser?.uid;
    if (owner) data.owner = owner;
    // Bounded by the account — else a sign-out left the bell on "Enabling…"; the id is fixed.
    await abandonOnSignOut(setDoc(doc(db, COLLECTIONS.pushSubscriptions, id), data), { uid: owner, watch: cb => onAuthStateChanged(auth, cb) });
}

/**
 * Remove a push subscription from Firestore (user unsubscribed or revoked permission).
 * @param {string} endpoint
 */
export async function deletePushSubscription(endpoint) {
    if (!endpoint) return;
    // NO OWNER, NO DELETE: the rule would refuse it anyway, after a round trip a sign-out's 1.5s
    // time-box may not have. `releaseDevicePush` then drops the BROWSER subscription instead.
    const u = auth.currentUser;
    if (!u || u.isAnonymous) throw Object.assign(new Error('push/no-owner-session'), { code: 'push/no-owner-session' });
    const id = await endpointId(endpoint);
    await deleteDoc(doc(db, COLLECTIONS.pushSubscriptions, id));
}

// ---- Staff Contact ----

/**
 * Load a staff member's contact record from Firestore; null if none exists yet.
 * @param {string} memberName
 * @returns {Promise<{memberName: string, workEmail: string, updatedAt?: import('firebase/firestore').Timestamp}|null>}
 */
export async function getStaffContact(memberName) {
    const snap = await getDoc(doc(db, COLLECTIONS.staffContact, memberName));
    // The rules hold a staffContact record to these fields (`hasOnly`), which the SDK cannot know.
    return snap.exists() ? /** @type {{memberName: string, workEmail: string, updatedAt?: import('firebase/firestore').Timestamp}} */ (snap.data()) : null;
}

/**
 * Save or overwrite a staff member's work email: by the member (settings.html) or an admin on their behalf
 * (operations.html). Firestore rules allow both paths.
 * @param {string} memberName
 * @param {string} workEmail
 * @returns {Promise<void>}
 */
export async function saveStaffContact(memberName, workEmail) {
    // writeWithClaimRetry: staffContact writes require the member's own `name` claim, and a token
    // that predates the claim self-heals by a forced refresh + one retry, like every name-gated write.
    await writeWithClaimRetry(() => setDoc(doc(db, COLLECTIONS.staffContact, memberName), {
        memberName,
        workEmail,
        updatedAt: serverTimestamp(),
    }, { merge: true }));
}

/**
 * Delete a staff member's contact record (owning member or admin, per the rules).
 * @param {string} memberName
 * @returns {Promise<void>}
 */
export async function deleteStaffContact(memberName) {
    await writeWithClaimRetry(() => deleteDoc(doc(db, COLLECTIONS.staffContact, memberName)));
}

/**
 * Fetch every staff contact record (admin-only — Firestore rules enforce this).
 * @returns {Promise<Array<{memberName: string, workEmail: string}>>}
 */
export async function getAllStaffContacts() {
    const snap = refuseCachedRead(await getDocs(collection(db, COLLECTIONS.staffContact)));
    return snap.docs.map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d =>
        /** @type {{memberName: string, workEmail: string}} */ (d.data()));
}

// ---- Password migration status (AUTH_AND_SESSIONS.md → "Password migration status") ----
// `passwordStatus/{memberName}` (doc id = display name). `resetAt` is written ONLY by Cloud Functions (Admin
// SDK) — resetMemberPassword, and setupRosterAuth wherever it puts an account on the surname default (a new
// account, a take-back, a re-enable); `passwordSetAt` by the member's own client after a successful
// updatePassword. Migrated ⇔ passwordSetAt newer than any resetAt. SEPARATE from staffContact so the
// security-sensitive resetAt never shares a member-writable doc.

/**
 * Read a member's password-migration record (owner or admin, Firestore rules). A `passwordSetAt` not yet
 * confirmed reads as its local ESTIMATE, not null — null would tell a member who had just chosen a password
 * they were on their surname.
 *
 * `refuseCached`: the forced set-password overlay (password-force.js) asks it, because it BLOCKS on the
 * answer. Offline, `getDoc` answers from this device's copy, which may still say "surname" after the member
 * chose their own password on another device — and the mandatory overlay then opened, telling them their
 * current password was their surname. A cached answer is refused as `unavailable` (`refuseCachedRead`), the
 * overlay's "could not read" path, so it fails open. Settings' chip keeps the cached answer: it only paints.
 * @param {string} memberName @param {{ refuseCached?: boolean }} [opts]
 * @returns {Promise<{ resetAt?: any, passwordSetAt?: any } | null>}
 */
export async function getPasswordStatus(memberName, { refuseCached = false } = {}) {
    const read = await getDoc(doc(db, COLLECTIONS.passwordStatus, memberName));
    const snap = refuseCached ? refuseCachedRead(read) : read;
    return snap.exists() ? snap.data({ serverTimestamps: 'estimate' }) : null;
}

/**
 * The member's last admin reset, asked BEFORE the app signs in — asked after, the SDK had already announced
 * and stored the user, so the Calendar granted the lost phone first. This signs in over the Identity Toolkit
 * REST API (a token the SDK never sees, stores or announces) and reads `passwordStatus/{name}` over Firestore
 * REST with it.
 * @param {string} email
 * @param {string} password   the surname default the silent path is about to try
 * @param {string} memberName
 * @param {number} timeoutMs  for the two requests together
 * @returns {Promise<number|null|'credential'|'throttled'>} ms (0 = never reset); null = could not be
 *   confirmed; 'credential' = the sign-in was REFUSED (`isRestCredentialRejection`: a wrong password,
 *   and also no such account and a disabled one) — the caller STOPS there, without the SDK sign-in,
 *   and remembers it (session.js); 'throttled' = Google's rate limit, which the caller does NOT retry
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
 * The member marks their own account as migrated, right after a successful `updatePassword`. `merge`
 * preserves any server-written `resetAt`; the rules require ONLY `passwordSetAt` to change and pin it to
 * request.time, so a wrong device clock can't fake ordering against `resetAt`. Name-gated →
 * writeWithClaimRetry self-heals a stale claim.
 * @param {string} memberName
 * @returns {Promise<void>}
 */
export async function savePasswordSetAt(memberName) {
    await writeWithClaimRetry(() => setDoc(doc(db, COLLECTIONS.passwordStatus, memberName), {
        passwordSetAt: serverTimestamp(),
    }, { merge: true }));
}

/**
 * Every password-status record (admin-only — Firestore rules enforce). Doc id is the member name.
 * @returns {Promise<Array<{ memberName: string, resetAt?: any, passwordSetAt?: any }>>}
 */
export async function getAllPasswordStatus() {
    const snap = refuseCachedRead(await getDocs(collection(db, COLLECTIONS.passwordStatus)));
    // The id AFTER the spread, as in getResetRequests: what the rules bind must win.
    return snap.docs.map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => ({ ...d.data(), memberName: d.id }));
}

// ---- The member's OWN password (own-password.js) ----
// Built once with every handle injected, so the rules run in Node; re-exported here unchanged.
const _ownPassword = buildPasswordClient({ auth, reauthenticateWithCredential, EmailAuthProvider, updatePassword, savePasswordSetAt, trackBackgroundWrite });
export const reauthenticateWithPassword = _ownPassword.reauthenticateWithPassword;
export const changeOwnPassword          = _ownPassword.changeOwnPassword;

// ---- Three account endpoints' callers (account-calls.js) ----
// Built once with the one handle they need, and re-exported here under their old names.
const _accountCalls = buildAccountCalls({ auth });
export const resetMemberPassword  = _accountCalls.resetMemberPassword;
export const getAccountSetupGaps  = _accountCalls.getAccountSetupGaps;
export const requestPasswordReset = _accountCalls.requestPasswordReset;

/**
 * A SHORT-LIVED url for the latest Huddle / Circular / Newsletter, or `null` to use the stored one. The RULE
 * lives in `document-url.js` (no Firebase, testable in Node); this is the part that cannot: the current user
 * and their ID token.
 * @param {'huddle'|'circular'|'newsletter'} kind
 * @returns {Promise<import('./document-url.js').SignedDocumentUrl|null>}  url + expiry + the signed file's type
 */
export async function fetchSignedDocumentUrl(kind) {
    const user = auth.currentUser;
    // No session, no ID token, so the request could only 401. Returning here keeps a signed-out
    // visitor's open instant rather than costing them a round trip to be refused.
    if (!user) return null;
    return requestSignedDocumentUrl(kind, () => user.getIdToken());
}

/** Admin-only Cloud Function returning the EXACT unique-account sign-in counts. */
const SIGN_IN_STATS_URL = functionUrl('getSignInStats');

/**
 * How many distinct accounts have signed in, and are still in use (admin only — enforced server-side). Exact,
 * unlike `getUsageStats`'s device-deduped figure, because Firebase Auth holds one record per account: `last7`/
 * `last30` count sign-ins, `active7`/`active30` the later of a sign-in and a token refresh, so a member who stays
 * signed in still counts. `notifDevices`/`notifApple` count push subscriptions, and are absent when that read
 * failed. Integers only; no identity is returned. Read-only, hence GET.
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
    if (!r.ok) { const e = await r.text(); throw new Error(`Server responded ${r.status}: ${e}`); }
    return r.json();
}

/**
 * One `resetRequests` record as Operations reads it — written by the server (requestPasswordReset),
 * so its fields are what that endpoint stores; `memberName` is the document id.
 * @typedef {{memberName: string, requestedAt?: import('firebase/firestore').Timestamp, count?: number, provisioned?: boolean, disabled?: boolean}} ResetRequest
 */

/**
 * All outstanding password-reset requests, newest first (admin only — enforced by the rules).
 * @returns {Promise<ResetRequest[]>}
 */
export async function getResetRequests() {
    const snap = refuseCachedRead(await getDocs(collection(db, COLLECTIONS.resetRequests)));
    return snap.docs
        // memberName AFTER the spread: the doc ID is what the rules and the endpoint bound, so it must win
        // over a differing field — otherwise Clear deleted `resetRequests/<field>`, a no-op Firestore reports
        // as success, and the row could never be cleared.
        .map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => /** @type {ResetRequest} */ ({ ...d.data(), memberName: d.id }))
        .sort((/** @type {ResetRequest} */ a, /** @type {ResetRequest} */ b) =>
            (b.requestedAt?.toMillis?.() ?? 0) - (a.requestedAt?.toMillis?.() ?? 0));
}

/**
 * Clear one request once the admin has actioned it (admin-only delete per the rules).
 * @param {string} memberName
 * @returns {Promise<void>}
 */
export async function clearResetRequest(memberName) {
    await writeWithClaimRetry(() => deleteDoc(doc(db, COLLECTIONS.resetRequests, memberName)));
}

// ---- The error log and the usage/speed counters ----
// The Firestore I/O lives in analytics-client.js, which takes every handle as an argument so it loads in
// Node; its header has the two properties every function there keeps.
const _analytics = buildAnalyticsClient({
    db, collections: COLLECTIONS,
    fs: {
        doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, collection, query, where, limit,
        serverTimestamp, increment, deleteField, FieldPath,
    },
    writeWithClaimRetry, appVersion: APP_VERSION,
    // The prunes' clock: when this session's ID token was issued, by the token service's clock — never
    // this device's (analytics-client.js header). No user or no token → null, and nothing is pruned.
    trustedNow: async () => {
        const t = await auth.currentUser?.getIdTokenResult();
        return t ? Date.parse(t.issuedAtTime) : null;
    },
});

export const logClientError      = _analytics.logClientError;
export const getClientErrors     = _analytics.getClientErrors;
export const resolveClientError  = _analytics.resolveClientError;
export const recordPageView      = _analytics.recordPageView;
export const recordActiveAccount = _analytics.recordActiveAccount;
export const recordPerfSample    = _analytics.recordPerfSample;
export const getPerfStats        = _analytics.getPerfStats;
export const getUsageStats       = _analytics.getUsageStats;

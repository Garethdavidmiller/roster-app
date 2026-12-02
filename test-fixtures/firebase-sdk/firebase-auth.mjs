// @ts-check
// Fake of https://www.gstatic.com/firebasejs/<ver>/firebase-auth.js — see state.mjs.
import { state } from './state.mjs';

/** The signed-in user the fake hands over (`signIn` in state.mjs builds one); a test reads only what it set. @typedef {{ uid: string }} FakeUser */

const auth = { get currentUser() { return state.currentUser; }, authStateReady: () => Promise.resolve() };
// Both record how they were asked, in `state.authInits` (never reset: Auth is initialised once, at import).
/** @param {unknown} app */
export function getAuth(app) { state.authInits.push({ fn: 'getAuth', app }); return auth; }
/** @param {unknown} app @param {unknown} deps */
export function initializeAuth(app, deps) { state.authInits.push({ fn: 'initializeAuth', app, deps }); return auth; }   // what firebase-client.js calls since v24.65
// The current account first, in a microtask, as the SDK does; then whatever `state.authListeners` is told.
/** @param {unknown} _auth @param {(u: any) => void} cb */
export function onAuthStateChanged(_auth, cb) {
    state.authListeners.add(cb);
    queueMicrotask(() => cb(state.currentUser));
    return () => { state.authListeners.delete(cb); };
}
export const indexedDBLocalPersistence = { type: 'indexeddb' };
export const browserLocalPersistence = { type: 'local' };
export const browserSessionPersistence = { type: 'session' };
/** @param {unknown} _auth @param {{ type: string }} p */
export async function setPersistence(_auth, p) { state.authOps.push({ op: 'setPersistence', type: p.type }); }
const record = (/** @type {string} */ op) => async (/** @type {unknown[]} */ ...args) => { state.authOps.push({ op, args: args.slice(1) }); return { user: state.currentUser }; };
export const signInWithEmailAndPassword = record('signInWithEmailAndPassword');
export const createUserWithEmailAndPassword = record('createUserWithEmailAndPassword');
export const signInAnonymously = record('signInAnonymously');
export const signInWithCustomToken = record('signInWithCustomToken');
export async function signOut() { state.authOps.push({ op: 'signOut' }); state.currentUser = null; }
/** @param {FakeUser} user @param {string} pw */
export async function updatePassword(user, pw) {
    state.authOps.push({ op: 'updatePassword', uid: user.uid, pw });
    const code = state.reauthRejects.get(`update:${pw}`);
    if (code) throw Object.assign(new Error(code), { code });
}
/** @param {FakeUser} user @param {{ email: string, pw: string }} cred */
export async function reauthenticateWithCredential(user, cred) {
    state.authOps.push({ op: 'reauthenticate', uid: user.uid, email: cred.email, pw: cred.pw });
    const code = state.reauthRejects.get(cred.pw);
    if (code) throw Object.assign(new Error(code), { code });
}
export const EmailAuthProvider = { credential: (/** @type {string} */ email, /** @type {string} */ pw) => ({ email, pw }) };

// @ts-check
/**
 * firebase-storage.mjs — the fake Storage SDK (firebase-client.test.mjs), a recorder like its siblings.
 *
 * Added by the test audit of 22 Dec 2026: with no Storage here, a document upload could not be run through the
 * real `firebase-client.js`, so the lines that wire the upload to the account (the stale-claim retry of the file,
 * and the commit that stops waiting when the account goes) were held only by a test that read their source text.
 * Every call lands in `state.storageOps`; `state.storageFailNext` refuses the next uploads with a code.
 */
import { state } from './state.mjs';

/** @param {any} app */
export function getStorage(app) { return { app }; }
/** @param {any} _storage @param {string} path */
export function ref(_storage, path) { return { fullPath: path }; }
/** @param {{ fullPath: string }} r @param {Blob} body @param {{ contentType?: string }} meta */
export async function uploadBytes(r, body, meta) {
    state.storageOps.push({ op: 'upload', path: r.fullPath, size: body.size, contentType: meta?.contentType, uid: state.currentUser?.uid ?? null });
    const fail = state.storageFailNext;
    if (fail && fail.times > 0) { fail.times--; throw Object.assign(new Error(fail.code), { code: fail.code }); }
    return { ref: r };
}
/** @param {{ fullPath: string }} r */
export async function getDownloadURL(r) { return `https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/${encodeURIComponent(r.fullPath)}?alt=media&token=t`; }
/** @param {{ fullPath: string }} r */
export async function deleteObject(r) { state.storageOps.push({ op: 'delete', path: r.fullPath }); }

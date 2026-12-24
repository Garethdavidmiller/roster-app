// @ts-check
/**
 * document-url.js — asks the server for a SHORT-LIVED document url, and decides what a refusal means. No Firebase and
 * no DOM, so it loads in Node; the caller supplies the token.
 *
 * ── THE RULE: IT NEVER THROWS, AND `null` IS NOT A FAILURE ──
 * Every caller has a fallback — the permanent `storageUrl` in the Firestore document — so `null` means "carry on the
 * old way". The cases that reach it are all NORMAL, logged and never shown to a member:
 * · 503 — the IAM grant (`serviceAccountTokenCreator`) is missing (RECOVERY_RUNBOOK.md)
 * · 403 — a session with no bound `name` and no `admin` claim: a lapsed token, not an intruder
 * · 404 — nothing published yet; the caller's own "no document" branch handles it
 * · a timeout, or offline — an offline-first app must never turn a document into a dead button
 */

import { fetchWithTimeout } from './fetch-timeout.js';
import { functionUrl } from './function-url.js';

/** AUTH_AND_SESSIONS.md → "The document files (E6)". */
export const DOCUMENT_URL_ENDPOINT = functionUrl('getDocumentUrl');

/** Short on purpose: it sits between a tap and a document opening, and the stored url is right there. */
export const DOCUMENT_URL_TIMEOUT_MS = 8_000;

/**
 * @typedef {{ url: string, expiresAt: number, fileType: string|null, storagePath: string|null }} SignedDocumentUrl
 */

/**
 * The limit covers the token too: renewing a lapsed one can take Firebase up to a minute.
 * @template T @param {Promise<T>} job @returns {Promise<T>}
 */
function withinLimit(job) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no sign-in token in time')), DOCUMENT_URL_TIMEOUT_MS); });
    return Promise.race([job, /** @type {Promise<never>} */ (late)]).finally(() => clearTimeout(timer));
}

/**
 * Ask for a short-lived url for the latest document of `kind`.
 * @param {string} kind  'huddle' | 'circular' | 'newsletter'
 * @param {() => Promise<string>} getToken  supplies a Firebase ID token
 * @param {typeof fetchWithTimeout} [doFetch]  seam for tests
 * @returns {Promise<SignedDocumentUrl|null>} null to use the stored url
 */
export async function requestSignedDocumentUrl(kind, getToken, doFetch = fetchWithTimeout) {
    try {
        const started = Date.now();
        const token = await withinLimit(getToken());
        const r = await doFetch(DOCUMENT_URL_ENDPOINT, {
            method:  'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body:    JSON.stringify({ kind }),
        }, Math.max(1, DOCUMENT_URL_TIMEOUT_MS - (Date.now() - started)));   // what the token left of the one limit
        if (!r.ok) {
            console.warn(`[documentUrl] ${kind}: server said ${r.status} — using the stored url`);
            return null;
        }
        const { url, expiresAt, fileType, storagePath } = await r.json();
        // A 200 carrying no url: never hand `undefined` on to be opened.
        if (typeof url !== 'string' || !url) return null;
        // THE EXPIRY AND THE FILE TYPE TRAVEL WITH THE URL. The EXPIRY: a member may tap twenty minutes after the
        // viewer opened, so a url with no readable expiry is not used. The FILE TYPE: the server signs the LATEST
        // document, not always the copy the client holds, whose own type could open a .docx directly or send a PDF to
        // the Office viewer.
        if (!Number.isFinite(expiresAt)) return null;
        // AND SO DOES THE FILE IT SIGNED: "the latest" is read twice, here and from Firestore, and an upload between
        // the two makes them different files, so `resolveDocumentOpenUrl` compares. `null` means an older server, and
        // is accepted so the two halves can deploy in either order.
        return {
            url, expiresAt,
            fileType:    typeof fileType === 'string' ? fileType : null,
            storagePath: typeof storagePath === 'string' && storagePath ? storagePath : null,
        };
    } catch (err) {
        console.warn(`[documentUrl] ${kind}: could not mint a short-lived url —`, err);
        return null;
    }
}

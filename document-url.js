// @ts-check
/**
 * document-url.js — asking the server for a SHORT-LIVED document url, and deciding what a refusal means.
 * Imports `fetch-timeout.js` and `function-url.js` and nothing else; no Firebase, no DOM.
 *
 * Its own module because it is a RULE — which server answers mean "carry on the old way" — and
 * `firebase-client.js` cannot be imported by a Node test (it imports the Firebase SDK from gstatic); the same
 * remedy as `storage-utils.js`. The caller supplies the token, the only part that needs Firebase.
 *
 * ── THE RULE: IT NEVER THROWS, AND `null` IS NOT A FAILURE ──────────────────────────────────────
 *
 * Every caller has a working fallback — the permanent `storageUrl` already in the Firestore document — so an
 * exception is useless to them. `null` means "carry on the old way", which is what a member saw yesterday.
 *
 * The cases that reach `null` are all NORMAL:
 *   · 503 — the IAM grant (`serviceAccountTokenCreator`) is missing. RECOVERY_RUNBOOK.md records it as
 *   granted on the shared runtime account, so this is the exception — but it is the reason the fallback
 *   exists.
 *   · 403 — a session with no bound `name` and no `admin` claim: a lapsed token, not an intruder — the document
 *   surfaces are already gated on the client.
 *   · 404 — nothing published yet. The caller's own "no document" branch handles it.
 *   · a timeout, or offline — an offline-first app must never turn a document into a dead button.
 *
 * None is surfaced to a member; they are logged and dropped.
 */

import { fetchWithTimeout } from './fetch-timeout.js';
import { functionUrl } from './function-url.js';

/** The endpoint. AUTH_AND_SESSIONS.md → "The document files (E6)". */
export const DOCUMENT_URL_ENDPOINT = functionUrl('getDocumentUrl');

/** Short on purpose: this sits between a tap and a document opening, and the stored url is right there. */
export const DOCUMENT_URL_TIMEOUT_MS = 8_000;

/**
 * @typedef {{ url: string, expiresAt: number, fileType: string|null, storagePath: string|null }} SignedDocumentUrl
 */

/** A lapsed token is renewed over the network, on Firebase's own clock of up to a minute, and the limit above is on the whole
 *  wait. @template T @param {Promise<T>} job @returns {Promise<T>} */
function withinLimit(job) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no sign-in token in time')), DOCUMENT_URL_TIMEOUT_MS); });
    return Promise.race([job, /** @type {Promise<never>} */ (late)]).finally(() => clearTimeout(timer));
}

/**
 * Ask for a short-lived url for the latest document of `kind`.
 *
 * @param {string} kind  'huddle' | 'circular' | 'newsletter'
 * @param {() => Promise<string>} getToken  supplies a Firebase ID token
 * @param {typeof fetchWithTimeout} [doFetch]  seam for tests; defaults to the real one
 * @returns {Promise<SignedDocumentUrl|null>} the signed url with its expiry and the file type of the
 *   document the SERVER signed, or null to use the stored one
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
            // Logged, never surfaced: the member is about to get their document either way.
            console.warn(`[documentUrl] ${kind}: server said ${r.status} — using the stored url`);
            return null;
        }
        const { url, expiresAt, fileType, storagePath } = await r.json();
        // A 200 carrying no url is a server we do not recognise. Treat it as no url rather than
        // handing `undefined` onward to be opened.
        if (typeof url !== 'string' || !url) return null;
        // ── THE EXPIRY AND THE FILE TYPE TRAVEL WITH THE URL ───────────────────────────
        // The EXPIRY: the url is minted when a viewer opens, and a member who taps twenty minutes later must
        // not be handed a dead link. The FILE TYPE of the document the server signed: it signs the LATEST,
        // not always the copy the client holds, so the client's own fileType could open a .docx directly (it
        // downloads) or send a PDF to the Office viewer. A url with no readable expiry is not used — the
        // stored one is right there.
        if (!Number.isFinite(expiresAt)) return null;
        // ── AND SO DOES THE FILE IT SIGNED ─────────────────────────────────────────────
        // `resolveDocumentOpenUrl` compares this with the document the caller holds: "the latest" is read
        // twice — here and from Firestore — and an upload between the two makes them different files. `null`
        // means an older server, accepted as it always was, so the two halves can deploy in either order.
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

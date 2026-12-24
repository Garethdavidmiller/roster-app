'use strict';

/**
 * functions/doc-url-core.js — who may be handed a document URL, for which document, and for how long. No Firebase,
 * HTTP, clock or node_modules, keeping `doc-url-core.test.mjs` in test:hygiene.
 *
 * WHY (owner decision): a PERMANENT tokenised URL bypasses `storage.rules`, so whoever holds one keeps the file until
 * retention (AUTH_AND_SESSIONS.md → "The document files (E6)", ARCHITECTURE.md EXC-007). Converting `.docx` to HTML was
 * REFUSED (a designed Circular would degrade), and so was requiring PDF (**they arrive as `.docx`**). So the Office
 * viewer stays and its URL is SHORT-LIVED.
 *
 * THE THREE RULES:
 * 1. WHO. `mayReceiveDocumentUrl` MIRRORS `firestore.rules` for `huddles`, `circulars`, `newsletters`: the BOUND member
 *    (`memberNameFromClaims`) or `admin`. The retired staff PIN's `calendarViewer` is refused. Never more permissive
 *    than the rule; `doc-url-core.test.mjs` reads `firestore.rules` to pin them together.
 * 2. WHICH. The caller names a KIND, never a storage path, collection or document id: a signer that signs what it is
 *    told is an arbitrary-read hole. `resolveKind` answers from a FIXED allowlist.
 * 3. HOW LONG. `signedUrlExpiry` must outlive mint → render → tap → MICROSOFT's server-side fetch of a `.docx`; fifteen
 *    minutes is short enough to matter and long enough that no ordinary open misses it.
 *
 * NOT DONE: it does NOT remove Microsoft (the Office viewer still fetches, and may cache — accepted), and URLs already
 * in circulation stay live until rotated or pruned.
 */

/** The only documents this endpoint will ever sign for. A fixed map, so the CALLER cannot name a path (rule 2). */
const DOC_KINDS = Object.freeze({
    huddle:     { collection: 'huddles',     label: 'Huddle' },
    circular:   { collection: 'circulars',   label: 'Weekly Retail Circular' },
    newsletter: { collection: 'newsletters', label: 'Marylebone Newsletter' },
});

/** How long a minted URL stays valid — sized against the Office viewer's fetch (rule 3), not how fast a person taps. */
const SIGNED_URL_TTL_MS = 15 * 60 * 1000;

/**
 * Is this caller allowed a URL at all? Rule 1. Fails closed on anything unexpected; the admin door is strictly `true`,
 * as the rules' is, so `"yes"` or `1` grants nothing.
 * @param {any} claims decoded ID-token claims
 * @returns {boolean}
 */
function mayReceiveDocumentUrl(claims) {
    if (!claims || typeof claims !== 'object') return false;
    // The BOUND name, as `isMember()` in the rules: a bare `name` is as often a self-set display name.
    if (memberNameFromClaims(claims)) return true;
    return holdsRole(claims, 'admin');
}

/**
 * A key of DOC_KINDS itself — an OWN property, so `constructor` or `__proto__` is never a kind.
 * @param {string} kind
 * @returns {kind is keyof typeof DOC_KINDS}
 */
function isDocKind(kind) {
    return Object.prototype.hasOwnProperty.call(DOC_KINDS, kind);
}

/**
 * Resolve a caller-supplied kind to a server-owned collection, or refuse. Strict: an exact match after trimming and
 * lowercasing — no prefix matching, no fallback. The refusal says nothing about why, so probing cannot learn the
 * allowlist.
 * @param {unknown} raw
 * @returns {{ ok: true, kind: string, collection: string, label: string } | { ok: false }}
 */
function resolveKind(raw) {
    if (typeof raw !== 'string') return { ok: false };
    const kind = raw.trim().toLowerCase();
    if (!isDocKind(kind)) return { ok: false };
    const entry = DOC_KINDS[kind];
    return { ok: true, kind, collection: entry.collection, label: entry.label };
}

/**
 * The requested kind from a request body, whatever its shape: firebase-functions v2 parses `req.body` only for
 * `Content-Type: application/json`, and read only there a valid `huddle` would be refused as unknown. Malformed JSON
 * yields `undefined`, and the same 400.
 * @param {any} body      req.body, in any of the shapes the runtime may hand over
 * @param {any} [rawBody] req.rawBody, read when the body itself carries nothing
 * @returns {unknown} the raw kind value, for `resolveKind` to accept or refuse
 */
function kindFromBody(body, rawBody) {
    return jsonBodyOf(body, rawBody).kind;
}

/**
 * The expiry instant for a URL minted at `nowMs` (passed in, so the window can be tested at its boundaries).
 * @param {number} nowMs
 * @returns {number} epoch ms
 */
function signedUrlExpiry(nowMs) {
    return nowMs + SIGNED_URL_TTL_MS;
}

/**
 * Is a storage path one this endpoint will sign FOR THIS KIND? The signer bypasses `storage.rules`, so a `roster/…`
 * path in a `circulars` document would become a genuine read of another object (`firestore.rules` also binds the field
 * to its prefix). The kind is an argument so that a wrong one is visible at the call site. The path comes from the
 * SERVER's own Firestore read, never the caller.
 * @param {unknown} kind  a resolved kind key from DOC_KINDS — 'huddle' | 'circular' | 'newsletter'
 * @param {unknown} path  the `storagePath` field of the document that kind resolved to
 * @returns {boolean}
 */
function isSignablePathForKind(kind, path) {
    if (typeof kind !== 'string' || !isDocKind(kind)) return false;
    if (typeof path !== 'string' || path.length === 0) return false;
    if (path.startsWith('/') || path.includes('..')) return false;
    const prefix = `${DOC_KINDS[kind].collection}/`;
    if (!path.startsWith(prefix)) return false;
    // Exactly ONE segment under the prefix: nothing this app writes nests, so a nested path is not a document of this
    // kind.
    const rest = path.slice(prefix.length);
    return rest.length > 0 && !rest.includes('/');
}

const { memberNameFromClaims, holdsRole } = require('./member-identity');
const { jsonBodyOf } = require('./request-helpers');

module.exports = {
    DOC_KINDS,
    kindFromBody,
    SIGNED_URL_TTL_MS,
    mayReceiveDocumentUrl,
    resolveKind,
    signedUrlExpiry,
    isSignablePathForKind,
};

'use strict';

/**
 * functions/doc-url-core.js — who may be handed a document URL, for which document, and for how long. No
 * Firebase, HTTP, clock or node_modules, keeping `doc-url-core.test.mjs` in test:hygiene. Imported by
 * `functions/documents.js` (`getDocumentUrl`) and `functions/doc-link-rotation.js` (`DOC_KINDS`).
 *
 * WHY (owner, 19 Sep 2026): the documents opened through a PERMANENT tokenised URL that bypasses
 * `storage.rules`, so whoever held one kept the file until retention (AUTH_AND_SESSIONS.md → "The document
 * files (E6)", ARCHITECTURE.md EXC-007). Converting `.docx` to HTML was REFUSED (a designed Circular would
 * degrade), and requiring PDF too (**they arrive as `.docx`**). So the Office viewer stays and its URL is
 * SHORT-LIVED.
 *
 * THE THREE RULES:
 * 1. WHO. `mayReceiveDocumentUrl` MIRRORS `firestore.rules` for `huddles`, `circulars`, `newsletters`: the
 *    BOUND member (`memberNameFromClaims`) or `admin`. The retired staff PIN's `calendarViewer` is refused.
 *    It must never be more permissive than the rule; `doc-url-core.test.mjs` reads `firestore.rules` itself
 *    to pin them together.
 * 2. WHICH. `resolveKind` answers from a FIXED allowlist: never a storage path, collection or document id
 *    from the caller (a signer that signs what it is told is an arbitrary-read hole). The caller names a KIND
 *    ('huddle' | 'circular' | 'newsletter').
 * 3. HOW LONG. `signedUrlExpiry` must outlive mint → render → tap → MICROSOFT's server-side fetch of a
 *    `.docx`; fifteen minutes is short enough to matter and long enough that no ordinary open misses it.
 *
 * NOT DONE, stated so nobody claims it: it does NOT remove Microsoft (the Office viewer still fetches, and
 * may cache — accepted), and URLs already in circulation stay live until rotated or pruned.
 */

/**
 * The only documents this endpoint will ever sign for, and where each lives.
 *
 * A fixed map, not a template: the value of this endpoint is that the CALLER cannot name a path.
 * Adding a kind is a deliberate edit here, next to the reason the list is closed.
 */
const DOC_KINDS = Object.freeze({
    huddle:     { collection: 'huddles',     label: 'Huddle' },
    circular:   { collection: 'circulars',   label: 'Weekly Retail Circular' },
    newsletter: { collection: 'newsletters', label: 'Marylebone Newsletter' },
});

/**
 * How long a minted URL stays valid. See rule 3 in the header — this is sized against the Office
 * viewer's server-side fetch, not against how fast a person taps.
 */
const SIGNED_URL_TTL_MS = 15 * 60 * 1000;

/**
 * Is this caller allowed a URL at all? MIRRORS `firestore.rules` (two doors; a decoded token implies
 * `request.auth != null`); never `calendarViewer`. Fails closed on anything unexpected; `admin === true`, as
 * the rules' `== true`, so `"yes"` or `1` grants nothing.
 * @param {any} claims decoded ID-token claims
 * @returns {boolean}
 */
function mayReceiveDocumentUrl(claims) {
    if (!claims || typeof claims !== 'object') return false;
    // The member door is the BOUND name (v24.23), exactly as `isMember()` in the rules: a bare
    // `name` string is a self-set display name as often as it is a member. member-identity.js.
    if (memberNameFromClaims(claims)) return true;
    if (claims.admin === true) return true;
    return false;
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
 * Resolve a caller-supplied kind to a server-owned collection, or refuse.
 *
 * Deliberately strict: an exact match against the allowlist, on a string, after trimming and
 * lowercasing — and nothing clever. No prefix matching, no fallback, no "if it looks like a
 * collection name". The refusal carries no detail about why, because the caller does not need to
 * learn the shape of the allowlist by probing it.
 *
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
 * The requested kind from a request body, whatever its shape: firebase-functions v2 parses `req.body` only
 * for `Content-Type: application/json`, so `body.kind` was undefined and a valid `huddle` answered 400
 * "Unknown document kind" — telling the caller the one untrue thing. Malformed JSON yields `undefined` and
 * the same 400. The reading is `jsonBodyOf` (request-helpers.js), shared by every endpoint
 * (functions-core-8).
 * @param {any} body      req.body, in any of the shapes the runtime may hand over
 * @param {any} [rawBody] req.rawBody, read when the body itself carries nothing
 * @returns {unknown} the raw kind value, for `resolveKind` to accept or refuse
 */
function kindFromBody(body, rawBody) {
    return jsonBodyOf(body, rawBody).kind;
}

/**
 * The expiry instant for a URL minted at `nowMs`.
 *
 * Takes the clock rather than reading one, so the window can be tested at its boundaries without
 * waiting fifteen minutes — the same discipline `overtime-core.js` uses for every deadline.
 *
 * @param {number} nowMs
 * @returns {number} epoch ms
 */
function signedUrlExpiry(nowMs) {
    return nowMs + SIGNED_URL_TTL_MS;
}

/**
 * Is a storage path one this endpoint will sign FOR THIS KIND? The signer bypasses `storage.rules` and
 * returns a working URL for whatever it is given, so a `roster/…` path in a `circulars` document would become
 * a genuine read of another object (`firestore.rules` also binds the field to its prefix).
 * `isSignablePath(path)` could not be asked correctly; with the kind an argument, a wrong kind is visible at
 * the call site. The path still comes from the SERVER's own Firestore read, never the caller.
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
    // Exactly ONE segment under the prefix. Without this, `huddles/x/../../y` is already refused by
    // the `..` check above, but `huddles/nested/thing` would not be — and nothing this app writes
    // has ever nested, so a nested path is by definition not a document of this kind.
    const rest = path.slice(prefix.length);
    return rest.length > 0 && !rest.includes('/');
}

const { memberNameFromClaims } = require('./member-identity');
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

// @ts-check
/**
 * upload-commit.js — what to do after a document upload's Firestore write fails AMBIGUOUSLY.
 *
 * ── THE SITUATION ───────────────────────────────────────────────────────────────────────────────
 *
 * Uploading a Huddle, Circular or Newsletter writes a versioned object to Storage, then one date-keyed
 * Firestore document pointing at it. Firestore can raise `deadline-exceeded` or `unavailable` AFTER the
 * server has committed, so the client cannot tell from the error whether its write landed.
 *
 * Retrying is not safe: a date-keyed `setDoc` is idempotent against ITSELF only, and this document has
 * several writers (two admins, two tabs, a phone and a desk):
 *
 *     A commits, and sees deadline-exceeded.
 *     B reads A's file, uploads its own, commits, and deletes A's now-superseded object.
 *     A retries — and points the live document back at a Storage path B has already deleted.
 *
 * Nothing errors; the document simply 404s when a member taps it — the outcome the versioned-path scheme
 * exists to make impossible.
 *
 * A module rather than a branch because it is a RULE, and `firebase-client.js` (which imports the SDK from
 * gstatic) cannot be loaded in Node.
 *
 * The rule: **resolve the ambiguity by READING, and act only on what the read says.**
 *
 *   · the live path is OURS          → our first write committed. Stop; writing again is a no-op
 *                                      at best and a lost race at worst.
 *   · the live path is UNCHANGED     → nothing of ours committed. Re-issue.
 *   · the live path is SOMETHING ELSE → another upload superseded us. Never overwrite it.
 *
 * A read that FAILS is not a fourth answer but the absence of one, and must not be permission to write: with
 * a failed read standing in for the ambiguity, a blind retry re-opens the ORIGINAL race (B, who can read,
 * supersedes A; A retries and points the document at B's deleted path). So the fourth answer is `ambiguous`:
 * **do not write, and do not roll back either.** The upload is reported to the admin as unconfirmed and the
 * Storage object left where it is. That can leave an orphan — a file nothing points at, costing storage and
 * nothing else — far cheaper than a live document that 404s silently. The admin's retry begins with a fresh
 * authoritative pre-read.
 *
 * The rule this makes true: **we write again only when we have PROVED nobody superseded us.**
 */

/**
 * @typedef {object} CommitSituation
 * @property {string} ourPath        the Storage path THIS upload wrote
 * @property {string|null} oldPath   the path the document held before we started (null if none)
 * @property {string|null} livePath  the path it holds now (null if the document does not exist)
 * @property {boolean} readable      false when the post-failure read itself failed
 */

/**
 * Decide what an ambiguous commit means.
 *
 * @param {CommitSituation} situation
 * @returns {'committed'|'superseded'|'retry'|'ambiguous'}
 */
export function resolveUploadCommit({ ourPath, oldPath, livePath, readable }) {
    // No usable evidence. Uncertainty is not permission to write (see the header). Checked FIRST, because
    // `livePath` under an unreadable state is whatever the caller happened to be holding, and every other
    // branch reads it.
    if (!readable) return 'ambiguous';
    if (livePath && livePath === ourPath) return 'committed';
    // A live path that is neither ours nor the one we started from belongs to somebody else's upload.
    // `oldPath` null (no document when we began) is handled by the same test: any live path then arrived
    // after us.
    if (livePath && livePath !== oldPath) return 'superseded';
    // Either the document is gone, or it still holds exactly what it held before we started.
    return 'retry';
}

// @ts-check
/**
 * upload-commit.js — what to do after a document upload's Firestore write fails AMBIGUOUSLY.
 *
 * ── THE SITUATION ──
 * Uploading a Huddle, Circular or Newsletter writes a versioned object to Storage, then one date-keyed Firestore
 * document pointing at it. Firestore can raise `deadline-exceeded` or `unavailable` AFTER the server has committed.
 *
 * Retrying blindly is not safe, because this document has several writers (two admins, two tabs, a phone and a desk):
 *
 *     A commits, and sees deadline-exceeded.
 *     B reads A's file, uploads its own, commits, and deletes A's now-superseded object.
 *     A retries — and points the live document back at a Storage path B has already deleted.
 *
 * Nothing errors; the document simply 404s when a member taps it.
 *
 * The rule: **resolve the ambiguity by READING, and write again only when the read PROVES nobody superseded us.**
 *
 *   · the live path is OURS           → our first write committed. Stop.
 *   · the live path is UNCHANGED      → nothing of ours committed. Re-issue.
 *   · the live path is SOMETHING ELSE → another upload superseded us. Never overwrite it.
 *   · the read FAILS (`ambiguous`)    → **do not write, and do not roll back either.** The upload is reported as
 *     unconfirmed and the Storage object left where it is: an orphan file is far cheaper than a live document that 404s
 *     silently. The admin's retry begins with a fresh authoritative read.
 *
 * A module of its own because it is a RULE, and `firebase-client.js` cannot be loaded in Node.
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
    // Checked FIRST: `livePath` under an unreadable state is whatever the caller happened to be holding.
    if (!readable) return 'ambiguous';
    if (livePath && livePath === ourPath) return 'committed';
    // Neither ours nor the one we started from, so somebody else's. With `oldPath` null, any live path arrived after
    // us.
    if (livePath && livePath !== oldPath) return 'superseded';
    // The document is gone, or still holds what it held before we started.
    return 'retry';
}

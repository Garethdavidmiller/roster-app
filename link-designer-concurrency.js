// @ts-check
/**
 * link-designer-concurrency.js — the PURE decisions behind the Link Designer's co-editing safety: whether one
 * designer is about to overwrite another. `link-designer-design-store.js` makes the calls;
 * `link-designer-app.js` keeps the dialogs. Its own module because this logic produced three silent
 * overwrites of a colleague's work (a name-only rename that never moved a co-editor's baseline; a rename that
 * advanced ours over an intervening save; a failed read-back leaving neither a baseline nor an "unknown"
 * flag). The loser sees a successful save — exactly the shape that needs tests.
 */

/**
 * Did someone else save while this page was open?
 *  1. TIMESTAMP MISMATCH — the loaded `updatedAt` differs from the server's. Definitive.
 *  2. UNKNOWN BASELINE + SOMEONE ELSE'S NAME — weaker, but far better than treating unknown as "no conflict"
 *     (which once disabled the guard).
 * ACCEPTED LIMIT: two devices under the SAME display name never prompt on path 2; path 1 still catches it
 * whenever a baseline is known.
 * @param {{updatedAt?: any, updatedBy?: string, revision?: any}|null|undefined} data - the server document's data
 * @param {boolean} exists - whether the server document exists
 * @param {{loadedRevision?: number|null, loadedUpdatedAt: number|null, baselineUnknown: boolean, currentUser: string|null}} state
 * @returns {{by: string, at: any, rev: number|null}|null} the conflict to confirm — `rev` names the
 *   exact version shown, so a forced overwrite consents to THAT one — or null when it is safe to write
 */
export function conflictOf(data, exists, { loadedRevision = null, loadedUpdatedAt, baselineUnknown, currentUser }) {
    const d = data || {};
    // A missing document is not a conflict — the delete/purge paths own that answer, and the
    // timestamp rules below already fell through to null for it. Stated rather than left implicit,
    // because the revision rule that follows would otherwise read "we hold 5, the server holds
    // nothing" as somebody's save.
    if (!exists) return null;

    // ── PATH 0: THE REVISION (v22.18) — exact, and the only one with no window in it ────────────
    //
    // `updatedAt` is a serverTimestamp, so a writer cannot know its own write's value without a
    // SEPARATE read afterwards — and a colleague's save can land in that gap, leaving us holding a
    // baseline that points at a revision whose CONTENT we never took in. Our next save then matches,
    // skips the confirm, and silently overwrites them. A counter computed INSIDE the transaction is
    // derived from the value that same transaction read, so there is nothing to lose.
    //
    // ABSENT ≠ PRESENT, deliberately, in both directions. A design nobody has saved since v22.18
    // has no revision; if we hold one and the server does not, an older client has written over it,
    // which is a change. If the server has one and we do not, we loaded before that save. Both are
    // conflicts, and both are the safe answer.
    const freshRev = typeof d.revision === 'number' ? d.revision : null;
    if (!baselineUnknown && (loadedRevision !== null || freshRev !== null)) {
        return freshRev === loadedRevision ? null : { by: d.updatedBy || 'Someone', at: d.updatedAt || null, rev: freshRev };
    }

    const freshTs = exists ? (d.updatedAt?.toMillis?.() ?? null) : null;
    const tsMismatch = loadedUpdatedAt !== null && freshTs !== null && freshTs !== loadedUpdatedAt;
    const unknownButOthers = baselineUnknown && freshTs !== null
        && !!d.updatedBy && d.updatedBy !== currentUser;
    return (tsMismatch || unknownButOthers)
        ? { by: d.updatedBy || 'Someone', at: d.updatedAt || null, rev: freshRev }
        : null;
}

/**
 * What a write's read-back tells us about the NEXT save's baseline.
 *
 * The rule that matters: a read-back that FAILED, or returned no timestamp, must leave the baseline
 * flagged UNKNOWN — never merely null. `loadedUpdatedAt = null` on its own reads as "there is no
 * baseline to compare", which `conflictOf` treats as safe. Pairing it with `baselineUnknown = true`
 * is what keeps the weaker name-based check alive (v17.18).
 *
 * @param {number|null|undefined} millis - the read-back's updatedAt in millis, or null/undefined
 * @param {boolean} [ok=true] - false when the read-back itself threw
 * @returns {{loadedRevision: number|null, loadedUpdatedAt: number|null, baselineUnknown: boolean}}
 */
export function baselineAfterWrite(millis, ok = true) {
    const ts = ok ? (millis ?? null) : null;
    return { loadedRevision: null, loadedUpdatedAt: ts, baselineUnknown: ts === null };
}

/**
 * The baseline after a write whose REVISION we know exactly: a transaction that read N and wrote N+1 needs no
 * read-back, so a colleague's save cannot be mistaken for ours. `baselineAfterWrite` stays for a queued write
 * or a failed read-back. `loadedUpdatedAt: null` here is safe: the revision is known, and `conflictOf` checks
 * it first.
 * @param {number} revision the revision this write COMMITTED
 * @returns {{loadedRevision: number, loadedUpdatedAt: number|null, baselineUnknown: boolean}}
 */
export function baselineAfterCommit(revision) {
    return { loadedRevision: revision, loadedUpdatedAt: null, baselineUnknown: false };
}

/**
 * The baseline for a design we have just SELECTED — read from the list, not written (v22.18).
 *
 * The third arming case, and it needed saying once rather than at both call sites. A loaded entry
 * carries the revision the read returned, so the baseline is exact and `baselineUnknown` is false —
 * even when `updatedAt` is an unresolved `serverTimestamp()`, which is what our own recent write
 * reads back as on this device. Without the revision there is nothing new to know, so it falls
 * through to `baselineAfterWrite`'s rules, unchanged.
 *
 * @param {{revision?: any, updatedAt?: any, savedAt?: any}|null|undefined} entry the design row being selected
 * @returns {{loadedRevision: number|null, loadedUpdatedAt: number|null, baselineUnknown: boolean}}
 */
export function baselineFromEntry(entry) {
    const ts = entry?.updatedAt?.toMillis?.() ?? null;
    if (typeof entry?.revision === 'number') {
        return { loadedRevision: entry.revision, loadedUpdatedAt: ts, baselineUnknown: false };
    }
    // A QUEUED save leaves no revision and keeps the OLD server stamp (`recordSave` will not put a
    // local clock into `updatedAt`), plus a display-only `savedAt`. That stamp describes the version
    // before our write, so arming from it made our own write, once synced, read as a conflict on the
    // next save after switching back (whole-app review, Oct 2026). Unknown — what the save itself set.
    if (entry?.savedAt) return baselineAfterWrite(null);
    return baselineAfterWrite(ts);
}

/**
 * The revision a write should COMMIT, given what the transaction just read.
 *
 * Monotonic from whatever is there, so a design that predates the field starts at 1 and one that
 * has been saved before goes up by one. Never trusts a non-number — a corrupt value must not be
 * able to freeze the counter or send it backwards, which would make every later comparison agree
 * when it should not.
 *
 * @param {any} serverData the document data read INSIDE the transaction
 * @returns {number}
 */
export function nextRevision(serverData) {
    const r = serverData?.revision;
    return (typeof r === 'number' && Number.isFinite(r) && r >= 1) ? Math.floor(r) + 1 : 1;
}

/**
 * May a rename advance our baseline to its own write? A rename bumps `updatedAt`, so it MUST (or a
 * co-editor's save reverts it) — but blindly would skip the confirm over an intervening save. So only when
 * the document is still exactly the one we loaded; an unreadable pre-read (offline) does not advance, and the
 * next save prompts.
 * @param {number|null} preTs - the doc's updatedAt (millis) read immediately BEFORE the rename write
 * @param {number|null} ourBaseline - the baseline we hold for that doc
 * @param {boolean} [preReadOk=true] - false when the pre-read threw
 * @returns {boolean}
 */
export function canAdvanceBaseline(preTs, ourBaseline, preReadOk = true) {
    if (!preReadOk) return false;
    return preTs === ourBaseline;
}

/**
 * What a save, a rename or a delete changes about a list row (a design, or a bin entry) — compared to tell
 * whether the page changed the row while a read of the collection was out (`mergeListAnswer`).
 * @param {any} row
 * @returns {string}
 */
export function listRowSig(row) {
    return JSON.stringify([row?.name ?? null, row?.revision ?? null, row?.updatedBy ?? null, row?.updatedAt?.toMillis?.() ?? null,
        row?.savedAt instanceof Date ? row.savedAt.getTime() : null, row?.deletedBy ?? null, row?.deletedAt?.toMillis?.() ?? null]);
}

/**
 * A list as the page holds it NOW, with a collection read SINCE applied: replacing the list would drop a
 * "Save mine as new" copy, re-list a design just binned, or hand back a pre-save version. So the answer
 * applies to rows the page LEFT ALONE and new rows join; rows the page ADDED, REMOVED or CHANGED (or `holds`)
 * stay the page's. Nothing changed → the answer, row for row.
 * @template {{ id: string }} T
 * @param {T[]} now  the list as the page holds it when the answer lands
 * @param {T[]} answer  the rows the read returned
 * @param {Map<string, string>} asked  each id listed when the read went out → its `listRowSig` then
 * @param {(id: string) => boolean} [holds]  a row whose page copy wins however the answer reads it
 * @returns {T[]}
 */
export function mergeListAnswer(now, answer, asked, holds = () => false) {
    const mine = new Map(now.map(x => [x.id, x])), inAnswer = new Set(answer.map(x => x.id));
    const fromAnswer = answer.flatMap(x => {
        const own = mine.get(x.id);
        if (!asked.has(x.id)) return [own ?? x];   // new to the page: a colleague's, or made here and already on the server
        if (!own) return [];                         // removed here meanwhile
        return [listRowSig(own) !== asked.get(x.id) || holds(x.id) ? own : x];
    });
    return [...fromAnswer, ...now.filter(x => !asked.has(x.id) && !inAnswer.has(x.id))];
}

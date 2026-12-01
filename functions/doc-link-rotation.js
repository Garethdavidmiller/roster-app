'use strict';
/**
 * functions/doc-link-rotation.js — give every stored Huddle, Circular and Newsletter file a NEW link key, so
 * every copy of an old link stops opening it (ARCHITECTURE.md EXC-007; AUTH_AND_SESSIONS.md → "The document
 * files (E6)"). Run from Operations → Document links via `rotateDocumentLinks` (./documents.js, which owns
 * the admin check).
 *
 * WHAT IS REPLACED: each file's permanent BEARER link (`…/o/<path>?alt=media&token=<key>`), checked against
 * the file's `firebaseStorageDownloadTokens`, NOT storage.rules. The app keeps one in `storageUrl` as the
 * fallback when a 15-minute signed link cannot be had (owner, 7 Oct 2026 — DECISIONS.md); copies live in
 * histories, forwards, the Office viewer. The 15-minute links are signed from the PATH (getDocumentUrl), so
 * nothing members normally open is touched.
 *
 * THREE STEPS PER FILE: EXPAND, MIGRATE, CONTRACT
 *   1. EXPAND   — add the new key BESIDE the old one. Both open the file.
 *   2. MIGRATE  — point the record's stored link at the new key, in a transaction that changes it only while the
 *                 record still points at THIS file (an upload mid-run has its own fresh key, and is left alone).
 *   3. CONTRACT — keep only the new key. Every old link dies here, and only here.
 * Between any two steps the stored link still opens the file (swap-key-then-record leaves it dead if the
 * record write fails). A failure stops that ONE file at its step, old link working, reported; re-running is
 * safe.
 *
 * A FILE NO RECORD POINTS AT (an older version, a half-failed prune's leftover) LOSES its key and gets none —
 * not deleted (retention's decision).
 *
 * OR A NEW UPLOAD THAT NO RECORD NAMES YET (13 Nov 2026): both uploaders write the file before its record, so
 * for seconds it looks abandoned (once it lost its only key and its record arrived dead). As
 * `sweepHuddleOrphans` does, two checks stand between an unused file and losing its key:
 *   · AGE: younger than UNLINKED_MIN_AGE_MS (a day), or of unreadable age, keeps its key (`unlinkedTooNew`).
 *   · A SECOND LOOK: just before the first write the records are read again; a file named by then is left
 *   alone (`changedDuringRun`) — for a record arriving days late from a phone that lost signal.
 * Unused files are written first, straight after that look. A record later still arrives holding a dead link;
 * the next check counts it and Replace mends it.
 *
 * A STORED LINK THAT NO LONGER OPENS ITS FILE (13 Nov 2026) — the late record above (a re-sent browser write
 * is refused by the rules — documents-client.js; ingestHuddle's re-run is guarded — ./huddle-ingest.js).
 * Members still open the document (signed from the PATH); only the fallback is broken. Counted in
 * `recordsDeadLink` only on a file a run will rotate (MIGRATE mends it); `recordsMended` counts each record a
 * MIGRATE rewrote, once, after the transaction — not one rewritten first by somebody else or on a file left
 * before its records moved.
 *
 * EVERY FILE'S KEYS ARE READ FRESH, NEVER FROM THE LISTING, wherever they decide anything — and for
 * `recordsDeadLink` too: the admin presses Replace on its word, and a listing that arrived without keys would
 * report every link broken. One read per file; a run re-reads before it writes.
 *
 * EVERY WRITE IS A COMPARE-AND-SET: keys only if the object is unchanged (`ifGenerationMatch` +
 * `ifMetagenerationMatch` — else 412); records only if the stored link is EXACTLY the one read. A collision
 * is `changedDuringRun`, never a failure or a guess.
 * **But a refusal is not always somebody else's write**: the storage library and Firestore retry after a lost
 * answer and are then refused. So a refused key write reads the file back (`writeKeys`) and counts as this
 * run's when it is the same object carrying exactly these keys (nobody else knows them; no key is no key); a
 * record already holding this run's link moved in this run.
 *
 * A PREVIEW UNLESS ASKED (`rotate: true`): the READS (records, listing, second look) are the only place this
 * throws, all before the first write, so "could not read" means "nothing changed". Every write is caught per
 * file (`failed`).
 *
 * WHAT IT LEAVES ALONE: a record whose link it cannot read as a download link into its own folder of this
 * bucket (`recordsUnreadable`), or with none — counted, never written. **Nor broken**: any `token` such a
 * link carries is HELD, and a file carrying a held key is untouched (`held`).
 *
 * Needs nothing at load beyond ./doc-url-core.js (everything else injected), so it runs in the no-install
 * lane.
 */

const { DOC_KINDS } = require('./doc-url-core');

/** The custom metadata key Firebase Storage checks a download link's `token` against. */
const TOKEN_KEY = 'firebaseStorageDownloadTokens';
const DOWNLOAD_HOST = 'firebasestorage.googleapis.com';
/** Files handled at once. Enough to finish a few hundred files well inside the endpoint's limit. */
const DEFAULT_LIMIT = 4;

/**
 * How old an unused file must be before it loses its key (the header: a new upload is named by
 * nothing until its record lands). It must outlast the slowest upload between its file and its
 * record. The slowest designed path is the ingest converting a Word Huddle, which the function's
 * 60-second limit bounds; the Operations card saves its record seconds after the file — unless the
 * connection drops in between, when Firestore keeps the write and sends it on reconnecting, and the
 * persistent cache keeps it even across a closed app. A DAY covers all of that by a wide margin: the
 * same day, for the same reason, as HUDDLE_ORPHAN_MIN_AGE_MS (./huddle-retention.js). It costs little:
 * an unused file younger than a day keeps its key until a run the next day, and the report says so.
 */
const UNLINKED_MIN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The permanent link for `path` under `key` — the shape ingestHuddle writes and the browser's
 * getDownloadURL returns.
 * @param {string} bucketName
 * @param {string} path
 * @param {string} key
 */
function downloadUrl(bucketName, path, key) {
    return `https://${DOWNLOAD_HOST}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${key}`;
}

/**
 * The file a stored link opens, or null when it is not a download link into this bucket.
 * @param {unknown} url
 * @param {string} bucketName
 * @returns {string|null}
 */
function pathOfDownloadUrl(url, bucketName) {
    if (typeof url !== 'string' || !url) return null;
    let u;
    try { u = new URL(url); } catch (_) { return null; }
    if (u.protocol !== 'https:' || u.hostname !== DOWNLOAD_HOST) return null;
    // The object name is ONE encoded segment (its slashes are %2F), which the URL parser leaves encoded.
    const m = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(u.pathname);
    if (!m || m[1] !== bucketName) return null;
    try { return decodeURIComponent(m[2]); } catch (_) { return null; }
}

/**
 * The keys a file carries now, in order.
 * @param {{ metadata?: Record<string, unknown>|null }|null|undefined} metadata  the object resource `file.getMetadata()` resolves with
 * @returns {string[]}
 */
function keysOf(metadata) {
    const raw = metadata && metadata.metadata && metadata.metadata[TOKEN_KEY];
    return typeof raw === 'string' ? raw.split(',').map(k => k.trim()).filter(Boolean) : [];
}

/**
 * The `token` any link carries, readable or not — what a held link could still open a file with.
 * @param {string} url
 * @returns {string|null}
 */
function tokenOfAnyLink(url) {
    try { return new URL(url).searchParams.get('token') || null; }
    catch (_) {
        const m = /[?&]token=([^&#\s]+)/.exec(url);
        if (!m) return null;
        try { return decodeURIComponent(m[1]); } catch (__) { return m[1]; }
    }
}

/**
 * The precondition that makes a metadata write a compare-and-set: only the object, and only the
 * metadata, that `metadata` was read from.
 * @param {import('@google-cloud/storage').FileMetadata} metadata  an object resource, from getMetadata or the last setMetadata
 */
function sameObject(metadata) {
    return { ifGenerationMatch: metadata.generation, ifMetagenerationMatch: metadata.metageneration };
}

/**
 * A write refused because the file changed since it was read (412), or went (404): a re-upload
 * deletes the file it replaced once its record has moved, and retention deletes old ones.
 * @param {any} err
 */
function changedUnderUs(err) {
    const code = err && (err.code ?? err.status);
    return code === 412 || code === 404;
}

/**
 * Make `keys` a file's only keys (none for an empty list) on the object `before` was read from. Refused as
 * stale → read back: the same object carrying exactly these keys means the write landed (a library retry);
 * for no keys, somebody else's clear left it as this would. The one place a key is written.
 * @param {import('@google-cloud/storage').File} file
 * @param {import('@google-cloud/storage').FileMetadata} before  the object resource the write is guarded on
 * @param {string[]} keys
 * @returns {Promise<import('@google-cloud/storage').FileMetadata>} the object resource after the write
 * @throws the refusal itself when the write did not land, or any other failure
 */
async function writeKeys(file, before, keys) {
    try {
        // null REMOVES the key.
        const [after] = await file.setMetadata({ metadata: { [TOKEN_KEY]: keys.length ? keys.join(',') : null } },
            sameObject(before));
        return after;
    } catch (err) {
        if (!changedUnderUs(err)) throw err;
        /** @type {import('@google-cloud/storage').FileMetadata|null} */
        let now = null;
        try { [now] = await file.getMetadata(); } catch (_) { /* gone, or unreadable: the refusal stands */ }
        if (now && String(now.generation) === String(before.generation) && keysOf(now).join(',') === keys.join(',')) {
            return now;
        }
        throw err;
    }
}

/**
 * Read every record's stored link: which file each one opens, and the keys of the links this cannot
 * read. Read once before the files are listed, and again before a run clears anything (the header).
 * @param {import('firebase-admin/firestore').Firestore} db
 * @param {string[]} collections
 * @param {string} bucketName
 */
async function readRecords(db, collections, bucketName) {
    /** @type {Map<string, { ref: import('firebase-admin/firestore').DocumentReference, url: string }[]>} file path → the records whose stored link opens it, and that link as read */
    const linkedBy = new Map();
    /** Keys named by stored links this cannot read: a file carrying one is never touched. */
    const heldKeys = new Set();
    let withoutLink = 0;
    let unreadable = 0;
    for (const name of collections) {
        const snap = await db.collection(name).get();
        for (const doc of snap.docs) {
            const url = (doc.data() || {}).storageUrl;
            if (typeof url !== 'string' || !url) { withoutLink++; continue; }
            const path = pathOfDownloadUrl(url, bucketName);
            // Into its OWN kind's folder or not at all: a circulars record opening a huddles file is
            // a defect to report, never a link to rewrite (the same binding as isSignablePathForKind).
            if (!path || !path.startsWith(`${name}/`)) {
                unreadable++;
                const held = tokenOfAnyLink(url);
                if (held) heldKeys.add(held);
                continue;
            }
            const refs = linkedBy.get(path) || [];
            refs.push({ ref: doc.ref, url });
            linkedBy.set(path, refs);
        }
    }
    return { linkedBy, heldKeys, withoutLink, unreadable };
}

/** A record that names a file, with its stored link. @typedef {{ ref: import('firebase-admin/firestore').DocumentReference, url: string, dead: boolean }} LinkRef */
/**
 * One file and what the rotation will do to it: re-key it under the records in `refs`, or, with no
 * records, clear its spare keys (`meta` its metadata as first read).
 * @typedef {{ file: any, refs: LinkRef[]|null, meta?: any, namedSince?: boolean }} PlanEntry
 */

/**
 * Run `fn` over `items`, at most `limit` at a time.
 * @template T
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<void>} fn
 */
async function eachLimited(items, limit, fn) {
    let next = 0;
    const worker = async () => {
        while (next < items.length) await fn(items[next++]);
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}

/**
 * Every file is counted ONCE — in `linked`, `unlinkedWithKey`, `unlinkedTooNew`, `unlinkedWithoutKey`,
 * `held`, or `failed` at `read` — so they add up to `files` (a file found held on the second look moves from
 * `linked` to `held`). What a run then did (`rotated`, `cleared`, `changedDuringRun`, a later `failed`) is
 * counted on top.
 * @typedef {object} RotationReport
 * @property {boolean} rotate               false: a preview, and nothing was changed
 * @property {number}  files                files found in the three document folders
 * @property {number}  linked               of those, files a record's stored link opens
 * @property {number}  unlinkedWithKey      files no record points at that still carry a key — old enough to lose it
 * @property {number}  unlinkedTooNew       files no record points at that still carry a key, but younger than
 *                                          UNLINKED_MIN_AGE_MS or of unknown age: an upload may still be writing
 *                                          their record, so they keep it, for a run the next day
 * @property {number}  unlinkedWithoutKey   files no record points at, already without a key
 * @property {number}  held                 files a link this cannot read may open: never touched
 * @property {number}  recordsDeadLink      records of files in use whose stored link names a key the file no
 *                                          longer carries: dead until a run moves them onto the new key
 * @property {number}  recordsMissingFile   records whose stored link opens a file that is not there
 * @property {number}  recordsUnreadable    records whose stored link this cannot read (left alone)
 * @property {number}  recordsWithoutLink   records with no stored link at all
 * @property {number}  rotated              files given a new key, their records moved onto it
 * @property {number}  recordsMended        of the records in `recordsDeadLink`, those a run moved onto the new
 *                                          key, so they open their file again (always 0 in a preview)
 * @property {number}  cleared              unlinked files whose key was taken away
 * @property {number}  changedDuringRun     files an upload or another run changed mid-run: left alone
 * @property {{ path: string, step: 'read'|'expand'|'migrate'|'contract'|'clear' }[]} failed
 */

/**
 * Preview, or carry out, the rotation. See the header for every rule.
 * @param {object} deps
 * @param {import('@google-cloud/storage').Bucket} deps.bucket  the Storage bucket (`getStorage().bucket()`)
 * @param {import('firebase-admin/firestore').Firestore} deps.db  Firestore (`getFirestore()`)
 * @param {boolean} [deps.rotate]     true to change anything; anything else is a preview
 * @param {() => string} deps.newKey  a fresh, unguessable key (`crypto.randomUUID`)
 * @param {number} [deps.limit]       files handled at once
 * @param {number} [deps.nowMs]      the moment an unused file's age is measured from (default: now)
 * @returns {Promise<RotationReport>}
 */
async function rotateDocumentLinks({ bucket, db, rotate = false, newKey, limit = DEFAULT_LIMIT, nowMs = Date.now() }) {
    const collections = Object.values(DOC_KINDS).map(k => k.collection);

    // ── READ: which file each record's stored link opens ──────────────────────
    const { linkedBy, heldKeys, withoutLink: recordsWithoutLink, unreadable: recordsUnreadable } =
        await readRecords(db, collections, bucket.name);
    /** @type {any[]} */
    const files = [];
    for (const name of collections) {
        const [found] = await bucket.getFiles({ prefix: `${name}/` });
        files.push(...found);
    }
    const present = new Set(files.map(f => f.name));
    let recordsMissingFile = 0;
    for (const [path, refs] of linkedBy) if (!present.has(path)) recordsMissingFile += refs.length;

    /** @type {RotationReport} */
    const report = {
        rotate: rotate === true,
        files: files.length, linked: 0, unlinkedWithKey: 0, unlinkedTooNew: 0, unlinkedWithoutKey: 0, held: 0,
        recordsDeadLink: 0, recordsMissingFile, recordsUnreadable, recordsWithoutLink,
        rotated: 0, recordsMended: 0, cleared: 0, changedDuringRun: 0, failed: [],
    };

    /** @type {PlanEntry[]} */
    const plan = [];
    await eachLimited(files, limit, async (file) => {
        const refs = linkedBy.get(file.name);
        // EVERY file's keys are read FRESH, never trusted from the listing (the header says why). An
        // unused file's age is read from the same answer, so it is the age of the very object a clear
        // is guarded on.
        let meta;
        try { [meta] = await file.getMetadata(); }
        catch (_) { report.failed.push({ path: file.name, step: 'read' }); return; }
        const keys = keysOf(meta);
        if (keys.some(k => heldKeys.has(k))) { report.held++; return; }
        if (refs) {
            report.linked++;
            // A stored link naming a key this file no longer carries: dead, and mended by a run (the header).
            const marked = refs.map(r => ({ ...r, dead: !keys.includes(tokenOfAnyLink(r.url) ?? '') }));
            report.recordsDeadLink += marked.filter(r => r.dead).length;
            plan.push({ file, refs: marked });
            return;
        }
        if (!keys.length) { report.unlinkedWithoutKey++; return; }
        // Too new to be sure nothing will name it: an upload may still be writing its record (the
        // header). An age that cannot be read is not old enough — a stray key costs one more run, a
        // switched-off one is a record holding a dead link.
        const created = Date.parse((meta && meta.timeCreated) || '');
        if (!Number.isFinite(created) || nowMs - created < UNLINKED_MIN_AGE_MS) { report.unlinkedTooNew++; return; }
        report.unlinkedWithKey++;
        plan.push({ file, refs: null, meta });
    });
    if (!report.rotate) return report;

    // ── A SECOND LOOK at the records — before the first write, so it may still throw ──
    // A record written since the first read can name a file that read found unused (the header).
    const clears = plan.filter(p => !p.refs);
    if (clears.length) {
        const again = await readRecords(db, collections, bucket.name);
        for (const p of clears) {
            p.namedSince = again.linkedBy.has(p.file.name) || keysOf(p.meta).some(k => again.heldKeys.has(k));
        }
    }

    // ── WRITE: the unused files first, straight after that look; nothing below may throw ──
    await eachLimited(clears, limit, async ({ file, meta, namedSince }) => {
        if (namedSince) { report.changedDuringRun++; return; }
        try {
            // Only from the object whose keys were counted.
            await writeKeys(file, meta, []);
            report.cleared++;
        } catch (err) {
            if (changedUnderUs(err)) report.changedDuringRun++;
            else report.failed.push({ path: file.name, step: 'clear' });
        }
    });
    await eachLimited(plan.filter(/** @returns {p is PlanEntry & { refs: LinkRef[] }} */ (p) => !!p.refs), limit, async ({ file, refs }) => {
        // 1 · EXPAND — the old keys stay, so the stored link keeps opening the file.
        /** @type {string} */
        let key;
        /** @type {import('@google-cloud/storage').FileMetadata} */
        let expanded;
        try {
            key = newKey();
            if (typeof key !== 'string' || !key) throw new Error('no key');
            const [now] = await file.getMetadata();
            const kept = keysOf(now).filter(k => k !== key);
            // Held since the first look: it moves from `linked` to `held`, so it is still counted once.
            if (kept.some(k => heldKeys.has(k))) { report.linked--; report.held++; return; }
            expanded = await writeKeys(file, now, [...kept, key]);
        } catch (err) {
            if (changedUnderUs(err)) report.changedDuringRun++;
            else report.failed.push({ path: file.name, step: 'expand' });
            return;
        }
        // 2 · MIGRATE — only a record that still points at this file.
        const url = downloadUrl(bucket.name, file.name, key);
        let moved = 0;
        try {
            for (const { ref, url: was, dead } of refs) {
                const changed = await db.runTransaction(async (/** @type {import('firebase-admin/firestore').Transaction} */ tx) => {
                    const snap = await tx.get(ref);
                    const now = snap.exists ? (snap.data() || {}) : null;
                    // Already this run's new link: an earlier attempt of THIS transaction committed and
                    // its answer was lost, so Firestore ran it again (the header). Nobody else knows `key`.
                    if (now && now.storageUrl === url) return true;
                    // Only a record nobody has written since it was read: an upload that moved it, or
                    // replaced the file at the same path, has given it a link of its own.
                    if (!now || now.storageUrl !== was) return false;
                    tx.update(ref, { storageUrl: url });
                    return true;
                });
                // Out here, once per record: Firestore may run the function above more than once.
                if (!changed) moved++;
                else if (dead) report.recordsMended++;
            }
        } catch (_) { report.failed.push({ path: file.name, step: 'migrate' }); return; }
        // Every record was rewritten by somebody else: the file is left as it is — with the spare
        // key, which nobody holds — for the next check to find, rather than contracted under records
        // that have left it.
        if (moved === refs.length) { report.changedDuringRun++; return; }
        // 3 · CONTRACT — only now does any old link stop working, and only on the object expanded.
        try {
            await writeKeys(file, expanded, [key]);
            report.rotated++;
        } catch (err) {
            if (changedUnderUs(err)) report.changedDuringRun++;
            else report.failed.push({ path: file.name, step: 'contract' });
        }
    });
    return report;
}

module.exports = { rotateDocumentLinks, downloadUrl, pathOfDownloadUrl, keysOf, TOKEN_KEY, UNLINKED_MIN_AGE_MS };

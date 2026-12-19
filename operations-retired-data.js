// @ts-check
/**
 * operations-retired-data.js — Operations → Retired data: delete, once, what two retired features left in Firestore
 * (owner, 19 Dec 2026: "The overtime data can be removed from firebase"; "create a temporary button to delete it
 * all in operations").
 *
 * ── TEMPORARY ────────────────────────────────────────────────────────────────
 * This card, its `?` tips, and the two rules it needs — the admin's read and delete of `overtimeWindows`, and the
 * admin's delete of `analytics/origins` (firestore.rules, both marked TEMPORARY) — go TOGETHER, in one release, once the
 * card has reported nothing left (docs/MAINTENANCE_CALENDAR.md → "Now — press the button once v29.78 is live").
 * The rules shipped first (v29.75) because the client depends on them: one push would refuse every read for minutes.
 *
 * ── WHAT IT DELETES ──────────────────────────────────────────────────────────
 *  · `overtimeWindows` — the archived Overtime Availability beta's stored answers (docs/DATA_MODEL.md): each week,
 *    who it asked (`participants`), each answer (`submissions`) and each answer's history (`revisions`). Their
 *    retention purge went at v29.75 before the last weeks reached their 91 days; deleting early keeps the promise.
 *  · `analytics/origins` — the retired per-address counters (anonymous counts; nothing prunes them).
 *
 * ── FIRESTORE DOES NOT CASCADE, SO IT DESCENDS ───────────────────────────────
 * Deleting a week alone would orphan everything beneath it for good, and the parent could no longer be listed to
 * find them. So `planOvertimeDeletion` lists every level and orders the deletes BOTTOM-UP: each answer's revisions,
 * then the answer, then the week's participants, then the week LAST. `deleteInBatches` commits that list in order,
 * `BATCH_SIZE` at a time (Firestore takes 500 writes in a batch), and STOPS at the first batch that fails — so a week
 * is never deleted before what is under it, and a stopped run is finished by checking again and deleting the rest.
 * A week's documents are only found under a week that exists; the purge always deleted the week last, so none
 * should be stranded under a missing one.
 *
 * ── CHECK FIRST, THEN DELETE, BEHIND A CONFIRM ───────────────────────────────
 * Check only counts. Delete it all appears only when something was found, and asks again, naming what it deletes
 * and that it cannot be undone. A run is reported as done only for what was deleted; afterwards the card checks
 * again, so "Nothing is left to delete" is read from Firestore, never assumed.
 *
 * ── AN UPDATE WAITS FOR THE ANSWER ───────────────────────────────────────────
 * While a check or a run is out, `retiredDataRequestInFlight()` is true and Operations holds an update's reload
 * (operations-app.js `_opsBusy`), as Document links does.
 *
 * The walk, the order, the batching and every sentence are pure and tested in Node (operations-retired-data.test.mjs);
 * the wiring in the browser (e2e/operations.spec.js).
 */

/** The archived Overtime page's collection. */
export const OVERTIME_ROOT = 'overtimeWindows';
/** The retired per-address counters. */
export const ORIGINS_PATH = 'analytics/origins';
/** Deletes per batch: under Firestore's 500, with room to spare. */
export const BATCH_SIZE = 400;

/** This card's reads and runs still waiting for an answer. */
let _inFlight = 0;

/**
 * Whether a check or a run is still out — Operations' sign that an update's reload must wait.
 * @returns {boolean}
 */
export function retiredDataRequestInFlight() {
    return _inFlight > 0;
}

/** "1 week" / "3 weeks". @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Every Overtime document, in the order it must be deleted: bottom-up, each week LAST (the header).
 * @param {(path: string) => Promise<string[]>} listIds  the ids of the documents in the collection at `path`
 * @returns {Promise<{ weeks: number, paths: string[] }>}
 */
export async function planOvertimeDeletion(listIds) {
    /** @type {string[]} */
    const paths = [];
    const weeks = await listIds(OVERTIME_ROOT);
    for (const week of weeks) {
        const base = `${OVERTIME_ROOT}/${week}`;
        for (const answer of await listIds(`${base}/submissions`)) {
            for (const rev of await listIds(`${base}/submissions/${answer}/revisions`)) {
                paths.push(`${base}/submissions/${answer}/revisions/${rev}`);
            }
            paths.push(`${base}/submissions/${answer}`);
        }
        for (const who of await listIds(`${base}/participants`)) paths.push(`${base}/participants/${who}`);
        paths.push(base);
    }
    return { weeks: weeks.length, paths };
}

/**
 * `paths` in order, `size` at a time.
 * @param {string[]} paths @param {number} [size]
 * @returns {string[][]}
 */
export function inBatches(paths, size = BATCH_SIZE) {
    /** @type {string[][]} */
    const out = [];
    for (let i = 0; i < paths.length; i += size) out.push(paths.slice(i, i + size));
    return out;
}

/**
 * Commit the deletes in order, a batch at a time, stopping at the first that fails (the header).
 * @param {string[]} paths  in delete order
 * @param {(batch: string[]) => Promise<void>} commitBatch
 * @param {number} [size]
 * @returns {Promise<{ deleted: number, left: number, error: unknown }>}
 */
export async function deleteInBatches(paths, commitBatch, size = BATCH_SIZE) {
    let deleted = 0;
    for (const batch of inBatches(paths, size)) {
        try {
            await commitBatch(batch);
        } catch (error) {
            return { deleted, left: paths.length - deleted, error };
        }
        deleted += batch.length;
    }
    return { deleted, left: 0, error: null };
}

/**
 * @typedef {{ weeks: number, records: number, origins: boolean }} Found
 * `records` counts every Overtime document, the weeks included.
 */

/**
 * What a check found, as the card's lines, and whether there is anything to delete.
 * @param {Found} found
 * @returns {{ lines: string[], canDelete: boolean }}
 */
export function describeFound({ weeks, records, origins }) {
    if (!records && !origins) return { lines: ['Nothing is left to delete.'], canDelete: false };
    const lines = [];
    if (records) {
        lines.push(`${count(weeks, 'week', 'weeks')} of Overtime answers ${weeks === 1 ? 'is' : 'are'} stored: `
            + `${count(records, 'record', 'records')} in all — who was asked, each answer and its history.`);
    }
    if (origins) lines.push('The old count of which address staff used is still stored.');
    lines.push('Nothing has been deleted yet.');
    return { lines, canDelete: true };
}

/**
 * The confirm's message: what goes, and that it cannot come back.
 * @param {Found} found
 * @returns {string}
 */
export function confirmMessage({ weeks, records, origins }) {
    const parts = [];
    if (records) parts.push(`${count(weeks, 'week', 'weeks')} of Overtime answers (${count(records, 'record', 'records')})`);
    if (origins) parts.push('the old count of which address staff used');
    return `This deletes ${parts.join(' and ')}. It can’t be undone.`;
}

/**
 * Why a check could not count. Nothing changes on a check.
 * @param {unknown} err
 * @returns {string}
 */
export function checkFailure(err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'permission-denied') {
        return 'Couldn’t check: the server refused. The update that allows this may not be live yet — try again in a few minutes.';
    }
    return 'Couldn’t check — check your connection and try again. Nothing was deleted.';
}

/**
 * What a run did. Only what was deleted is called deleted.
 * @param {{ deleted: number, left: number, error: unknown }} result  the Overtime part's
 * @param {{ origins: boolean, originsDeleted: boolean }} extra
 * @returns {{ lines: string[], ok: boolean }}
 */
export function describeRun({ deleted, left, error }, { origins, originsDeleted }) {
    const ok = !error && (!origins || originsDeleted);
    const lines = [];
    if (deleted) lines.push(`Deleted ${count(deleted, 'Overtime record', 'Overtime records')}.`);
    if (origins && originsDeleted) lines.push('Deleted the old count of which address staff used.');
    if (!ok) {
        const notDone = [];
        if (error) notDone.push(`${count(left, 'Overtime record', 'Overtime records')}`);
        if (origins && !originsDeleted) notDone.push('the old address count');
        lines.push(`Couldn’t delete ${notDone.join(' or ')} — check your connection. `
            + 'Check again, then delete what is left: running it again is safe.');
    }
    return { lines, ok };
}

/**
 * Wire the card. Called once by operations-app.js; its collapse is wired there, with the others. `fs` is the
 * Firestore functions firebase-client.js re-exports, passed in so this module's rules are tested in Node.
 * @param {{ fs: { db: any, collection: Function, getDocs: Function, getDoc: Function, doc: Function, writeBatch: Function },
 *           askToConfirm: (opts: any) => Promise<boolean> }} deps
 */
export function initRetiredDataCard({ fs, askToConfirm }) {
    const checkBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('retiredDataCheckBtn'));
    const deleteBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('retiredDataDeleteBtn'));
    const out = document.getElementById('retiredDataResult');
    if (!checkBtn || !deleteBtn || !out) return;

    /** @param {string} path @returns {Promise<string[]>} */
    const listIds = async (path) => (await fs.getDocs(fs.collection(fs.db, path))).docs.map((/** @type {{ id: string }} */ d) => d.id);
    const originsRef = () => fs.doc(fs.db, ...ORIGINS_PATH.split('/'));
    /** One request, counted from start to answer. @template T @param {() => Promise<T>} work @returns {Promise<T>} */
    const tracked = async (work) => {
        _inFlight++;
        try { return await work(); } finally { _inFlight--; }
    };
    /** @param {string[]} lines @param {'' | 'ok' | 'err' | 'working'} [tone] */
    const show = (lines, tone = '') => {
        out.textContent = '';
        out.className = tone ? `huddle-feedback huddle-feedback--${tone}` : 'huddle-feedback';
        for (const text of lines) {
            const p = document.createElement('p');
            p.textContent = text;
            out.append(p);
        }
    };

    /** The last check's answer. @type {{ found: Found, paths: string[] } | null} */
    let last = null;

    /** Count what is stored. @returns {Promise<{ lines: string[], canDelete: boolean }>} */
    const check = async () => {
        last = null;
        deleteBtn.hidden = true;
        const { weeks, paths } = await planOvertimeDeletion(listIds);
        const origins = (await fs.getDoc(originsRef())).exists();
        last = { found: { weeks, records: paths.length, origins }, paths };
        const read = describeFound(last.found);
        deleteBtn.hidden = !read.canDelete;
        return read;
    };

    checkBtn.addEventListener('click', async () => {
        checkBtn.disabled = true;
        show(['Checking'], 'working');
        try {
            const read = await tracked(check);
            show(read.lines, read.canDelete ? '' : 'ok');
        } catch (err) {
            console.warn('[retiredData] check failed', err);
            show([checkFailure(err)], 'err');
        } finally {
            checkBtn.disabled = false;
        }
    });

    deleteBtn.addEventListener('click', async () => {
        if (!last) return;
        const { found, paths } = last;
        const yes = await askToConfirm({
            title: 'Delete the retired data?',
            message: confirmMessage(found),
            confirmLabel: 'Delete it all',
            danger: true,
        });
        if (!yes) return;
        checkBtn.disabled = true;
        deleteBtn.disabled = true;
        show(['Deleting — this can take a minute'], 'working');
        /** What the run did, once it is known. @type {string[]} */
        let ran = [];
        try {
            await tracked(async () => {
                const result = await deleteInBatches(paths, async (batch) => {
                    const wb = fs.writeBatch(fs.db);
                    for (const p of batch) wb.delete(fs.doc(fs.db, ...p.split('/')));
                    await wb.commit();
                });
                let originsDeleted = false;
                if (found.origins && !result.error) {
                    try {
                        const wb = fs.writeBatch(fs.db);
                        wb.delete(originsRef());
                        await wb.commit();
                        originsDeleted = true;
                    } catch (err) {
                        console.warn('[retiredData] origins delete failed', err);
                    }
                }
                const run = describeRun(result, { origins: found.origins, originsDeleted });
                if (result.error) console.warn('[retiredData] delete stopped', result.error);
                ran = run.lines;
                if (!run.ok) { show(run.lines, 'err'); return; }
                // Read back, never assumed: "Nothing is left" comes from Firestore (the header).
                const after = await check();
                show([...run.lines, ...after.lines], after.canDelete ? '' : 'ok');
            });
        } catch (err) {
            console.warn('[retiredData] re-check failed', err);
            show([...ran, 'Couldn’t check again afterwards. Press Check to see what is left.'], 'err');
        } finally {
            checkBtn.disabled = false;
            deleteBtn.disabled = false;
        }
    });
}

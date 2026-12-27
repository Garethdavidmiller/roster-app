// @ts-check
// @lane hygiene
/**
 * operations-doc-links.test.mjs — what Operations → Document links SAYS, and what it SENDS
 * (operations-doc-links.js; the server is functions/doc-link-rotation.js, tested by
 * doc-link-rotation.test.mjs and documents-endpoints.test.mjs). Part of test:hygiene.
 *
 * Organised by the three ways this card could mislead the admin who presses it:
 *  - CLAIMING NOTHING CHANGED WHEN IT MAY HAVE. A run whose answer is lost may have finished, so
 *    "nothing was changed" is said only where it is known — the endpoint itself said so, or the
 *    request never left — never on a 503 the platform sent when an instance died halfway through
 *    the writes, and never on a timeout.
 *  - CLAIMING IT IS DONE WHEN IT IS NOT. A run that changed nothing and failed on a file must not
 *    lead with "Done.", neither an answer this card cannot read nor a preview that could not check
 *    its files is shown as "nothing to replace", and a document whose stored link no longer opens
 *    its file is named as such — never left among the files simply "in use".
 *  - ASKING FOR A RUN BY ACCIDENT. The body says `rotate: true` only when the caller passed `true`
 *    itself; anything else is a preview, as it is on the server.
 * The wiring — the confirm, the buttons, the request leaving the real page — is e2e/operations-documents.spec.js.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
    ROTATE_LINKS_URL, requestLinkRotation, describePreview, describeResult, checkFailure, runFailure,
    initDocLinksCard, docLinksRequestInFlight,
} from '../operations-doc-links.js';
import { FETCH_TIMEOUT_CODE } from '../fetch-timeout.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const { rotateDocumentLinks, downloadUrl } = createRequire(REPO_ROOT_URL)('./functions/doc-link-rotation.js');

const BUCKET = 'myb-roster.appspot.com';
const FILES = ['huddles/2026-11-12-a1.pdf', 'circulars/2026-11-06-b2.docx'];
const DEAD_ONE = '1 document’s link no longer opens its file. Staff still open the document — the app opens it with a fresh link of its own, and uses this one only if that fails. Replacing the links fixes it.';
const MENDED_ONE = '1 document whose link no longer opened its file now has a working link.';

/**
 * The REAL server's preview over minimal fakes, read by this card: the contract between the two, which
 * hand-built reports cannot see.
 * @param {Record<string, () => Promise<any>>} files  path → what its getMetadata does
 * @param {Record<string, any[]>} records  collection → its records' data
 */
async function serverPreview(files, records) {
    const bucket = { name: BUCKET, getFiles: async (/** @type {{ prefix: string }} */ { prefix }) =>
        [Object.keys(files).filter(p => p.startsWith(prefix)).map(name => ({ name, getMetadata: files[name] }))] };
    const db = { collection: (/** @type {string} */ name) => ({ select: () => ({ get: async () => ({
        docs: (records[name] || []).map((d, i) => ({ ref: { path: `${name}/${i}` }, data: () => d })) }) }) }) };
    return describePreview(await rotateDocumentLinks({ bucket, db, newKey: () => 'k' }));
}

/**
 * The REAL server's RUN, read by this card — the same contract for the counts only a run reports. The
 * fakes keep each file's keys and each record's link; every write lands.
 * @param {Record<string, string[]>} files  path → the keys it carries
 * @param {Record<string, any>} records  record path → its data
 */
async function serverRun(files, records) {
    const keys = new Map(Object.entries(files));
    const store = new Map(Object.entries(records));
    const resource = (/** @type {string} */ name) => ({ name, generation: 1, metageneration: 1,
        timeCreated: '2026-01-01T00:00:00.000Z', metadata: { firebaseStorageDownloadTokens: (keys.get(name) || []).join(',') } });
    const file = (/** @type {string} */ name) => ({ name, getMetadata: async () => [resource(name)],
        setMetadata: async (/** @type {any} */ { metadata }) => {
            keys.set(name, String(metadata.firebaseStorageDownloadTokens ?? '').split(',').filter(Boolean));
            return [resource(name)];
        } });
    const bucket = { name: BUCKET, getFiles: async (/** @type {{ prefix: string }} */ { prefix }) =>
        [[...keys.keys()].filter(p => p.startsWith(prefix)).map(file)] };
    const snap = (/** @type {string} */ p) => ({ ref: { path: p }, exists: store.has(p), data: () => store.get(p) });
    const db = {
        collection: (/** @type {string} */ name) => ({ select: () => ({ get: async () => ({
            docs: [...store.keys()].filter(p => p.startsWith(`${name}/`)).map(snap) }) }) }),
        runTransaction: async (/** @type {(tx: any) => Promise<any>} */ fn) => fn({
            get: async (/** @type {{ path: string }} */ ref) => snap(ref.path),
            update: (/** @type {{ path: string }} */ ref, /** @type {any} */ d) => { store.set(ref.path, { ...store.get(ref.path), ...d }); },
        }),
    };
    return describeResult(await rotateDocumentLinks({ bucket, db, newKey: () => 'k', rotate: true }));
}

/** A report as the server sends one; `over` replaces fields. @param {Record<string, any>} [over] */
const report = (over = {}) => ({
    rotate: false, files: 0, linked: 0, unlinkedWithKey: 0, unlinkedWithoutKey: 0, held: 0,
    recordsMissingFile: 0, recordsUnreadable: 0, recordsWithoutLink: 0,
    rotated: 0, cleared: 0, changedDuringRun: 0, failed: [], ...over,
});

/** The error requestLinkRotation throws for an HTTP answer. @param {number} status @param {string} body */
const answered = (status, body) => new Error(`Server responded ${status}: ${body}`);

describe('requestLinkRotation — a run only when asked for in so many words', () => {
    /** A fetch that records what it was given and answers with `reply`. */
    function recordingFetch(reply = { ok: true, status: 200, json: async () => report(), text: async () => '' }) {
        /** @type {any[]} */
        const calls = [];
        /** @type {any} */
        const fetchFn = async (/** @type {any[]} */ ...args) => { calls.push(args); return reply; };
        return { calls, fetchFn };
    }

    test('rotate: true is sent only for true itself — a truthy look-alike asks for a preview', async () => {
        for (const [rotate, sent] of /** @type {[any, boolean][]} */ ([
            [true, true], [false, false], ['true', false], [1, false], [undefined, false], [{}, false],
        ])) {
            const { calls, fetchFn } = recordingFetch();
            await requestLinkRotation({ rotate, getToken: async () => 'tok', fetchFn });
            assert.deepEqual(JSON.parse(calls[0][1].body), { rotate: sent }, `rotate: ${JSON.stringify(rotate)}`);
        }
    });

    test('it POSTs to the endpoint as the signed-in admin, and waits past the server’s own 300 s', async () => {
        const { calls, fetchFn } = recordingFetch();
        await requestLinkRotation({ rotate: true, getToken: async () => 'id-token', fetchFn });
        const [url, init, timeoutMs] = calls[0];
        assert.equal(url, ROTATE_LINKS_URL);
        assert.equal(url, 'https://europe-west2-myb-roster.cloudfunctions.net/rotateDocumentLinks');
        assert.equal(init.method, 'POST');
        assert.equal(init.headers.Authorization, 'Bearer id-token');
        assert.equal(init.headers['Content-Type'], 'application/json');
        // Giving up first would report a run as unknown while the server was still finishing it.
        assert.ok(timeoutMs > 300_000, `the client gives up after ${timeoutMs} ms`);
    });

    test('an HTTP failure throws with its status and body, for the failure wording to read', async () => {
        const { fetchFn } = recordingFetch({ ok: false, status: 403, json: async () => ({}), text: async () => '{"error":"Forbidden — admin claim required"}' });
        await assert.rejects(
            requestLinkRotation({ rotate: false, getToken: async () => 'tok', fetchFn }),
            /^Error: Server responded 403: \{"error":"Forbidden — admin claim required"\}$/);
    });

    // No token, no request: 'a request that never left' (runFailure, below) sends through the same path.
});

describe('describePreview — what a run would touch, and only from an answer it can read', () => {
    test('an answer it cannot read is null — never "nothing to replace"', () => {
        for (const bad of [null, undefined, 'ok', {}, report({ rotate: true }), report({ linked: -1 }),
            report({ linked: 1.5 }), report({ files: '3' }), report({ failed: null }), { ...report(), linked: undefined },
            { ...report(), held: undefined }]) {
            assert.equal(describePreview(bad), null, JSON.stringify(bad));
        }
    });

    test('files in use and older files with a key are what a run replaces — and only they offer it', () => {
        const one = describePreview(report({ files: 1, linked: 1 }));
        assert.ok(one);
        assert.equal(one.canReplace, true);
        assert.match(one.lines[0], /^1 file is in use\. It gets a new link/);
        assert.match(one.lines.at(-1) ?? '', /^Nothing has changed yet\./);

        const many = describePreview(report({ files: 5, linked: 3, unlinkedWithKey: 2 }));
        assert.ok(many);
        assert.equal(many.canReplace, true);
        assert.match(many.lines[0], /^3 files are in use\. Each gets a new link/);
        assert.match(many.lines[1], /^2 older files are no longer used by the app\. Their links will simply stop working\./);

        const olderOnly = describePreview(report({ files: 1, unlinkedWithKey: 1 }));
        assert.equal(olderOnly?.canReplace, true, 'a forgotten file with a working link is worth replacing too');
    });

    test('nothing to replace says why — no files at all, or none with a link that works', () => {
        const empty = describePreview(report());
        assert.deepEqual(empty, { canReplace: false, lines: ['No Huddle, Circular or Newsletter files were found, so there is nothing to replace.'] });
        const dead = describePreview(report({ files: 2, unlinkedWithoutKey: 2 }));
        assert.equal(dead?.canReplace, false);
        assert.equal(dead?.lines[0], 'No file has a link that still works, so there is nothing to replace.');
        assert.ok(!dead?.lines.some(l => /Nothing has changed yet/.test(l)), 'no reassurance about a run that is not offered');
    });

    test('a file held by a link this cannot read is named, and never called "no link that works"', () => {
        const onlyHeld = describePreview(report({ files: 1, held: 1, recordsUnreadable: 1 }));
        assert.ok(onlyHeld);
        assert.equal(onlyHeld.canReplace, false);
        assert.equal(onlyHeld.lines[0], 'There is nothing this can safely replace.');
        assert.ok(onlyHeld.lines.includes('1 file keeps its old link. A document has a link this can’t read, and it may be the one that opens this file.'));
        const some = describePreview(report({ files: 3, linked: 1, held: 2, recordsUnreadable: 2 }));
        assert.equal(some?.canReplace, true, 'a held file does not stop the others');
        assert.ok(some?.lines.includes('2 files keep their old links. Some documents have links this can’t read, and they may be the ones that open these files.'));
    });

    test('records it will leave alone, and files it could not check, are named — not hidden', () => {
        const p = describePreview(report({ files: 3, linked: 1, recordsMissingFile: 2, recordsUnreadable: 1, failed: [{ path: 'huddles/x.pdf', step: 'read' }] }));
        assert.ok(p);
        assert.ok(p.lines.includes('2 documents point at files that are no longer there, so their links already don’t work.'));
        assert.ok(p.lines.includes('1 document has a link this can’t read. It will be left as it is.'));
        assert.ok(p.lines.includes('1 file couldn’t be checked.'));
    });

    test('files it could not check are never "nothing to replace" — it says so once, and asks for another check', () => {
        // An unchecked file is in no box, so with nothing else to offer the preview looked exactly like
        // one that found no working link — while every file it could not read may still have one.
        const failed = [{ path: 'huddles/a.pdf', step: 'read' }, { path: 'circulars/b.docx', step: 'read' }];
        for (const p of [describePreview(report({ files: 2, recordsUnreadable: 1, failed })),
            describePreview(report({ files: 3, held: 1, recordsUnreadable: 1, unlinkedTooNew: 1, failed }))]) {
            assert.ok(p);
            assert.equal(p.canReplace, false);
            assert.equal(p.lines[0], '2 files couldn’t be checked, so it isn’t known yet whether there is anything to replace. Check the links again in a minute.');
            assert.ok(!p.lines.some(l => /nothing to replace|nothing this can safely replace|link that still works/i.test(l)), p.lines.join(' / '));
            assert.equal(p.lines.filter(l => /couldn’t be checked/.test(l)).length, 1, p.lines.join(' / '));
        }
        assert.equal(describePreview(report({ files: 1, failed: [failed[0]] }))?.lines[0],
            '1 file couldn’t be checked, so it isn’t known yet whether there is anything to replace. Check the links again in a minute.');
    });

    test('unused files from the last day are named, left working and not offered — "nothing to replace YET"', () => {
        const only = describePreview(report({ files: 1, unlinkedTooNew: 1 }));
        assert.deepEqual(only, { canReplace: false, lines: [
            'There is nothing to replace yet.',
            '1 file from the last day isn’t used by the app, so its link is left working, in case an upload is still saving the document that uses it. Check again tomorrow to finish it.',
        ] });
        const mixed = describePreview(report({ files: 5, linked: 2, unlinkedWithKey: 1, unlinkedTooNew: 2 }));
        assert.equal(mixed?.canReplace, true);
        assert.ok(mixed?.lines.includes('2 files from the last day aren’t used by the app, so their links are left working, in case uploads are still saving the documents that use them. Check again tomorrow to finish them.'));
    });

    test('an older server’s report, without the newer counts, still reads — a malformed one does not', () => {
        // Functions and Hosting deploy in parallel, so this card can meet a server that predates the count.
        const older = report({ files: 2, linked: 1, unlinkedWithKey: 1 });
        assert.ok(!('unlinkedTooNew' in older) && !('recordsDeadLink' in older) && !('recordsMended' in older));
        assert.equal(describePreview(older)?.canReplace, true);
        assert.equal(describeResult({ ...older, rotate: true, rotated: 1, cleared: 1 })?.ok, true);
        for (const field of ['unlinkedTooNew', 'recordsDeadLink', 'recordsMended']) {
            for (const bad of [-1, 1.5, '1', null]) {
                assert.equal(describePreview(report({ files: 1, [field]: bad })), null, `${field}: ${JSON.stringify(bad)}`);
                assert.equal(describeResult(report({ rotate: true, [field]: bad })), null, `${field}: ${JSON.stringify(bad)}`);
            }
        }
    });

    test('the server’s own preview, when no file’s keys could be read, is read as "couldn’t check" (the real module)', async () => {
        const fails = async () => { throw new Error('read failed'); };
        const said = await serverPreview({ [FILES[0]]: fails, [FILES[1]]: fails }, {
            huddles: [{ storageUrl: downloadUrl(BUCKET, FILES[0], 'old-h') }],
            circulars: [{ storageUrl: downloadUrl(BUCKET, FILES[1], 'old-c') }],
        });
        assert.equal(said?.canReplace, false);
        assert.match(said?.lines[0] ?? '', /^2 files couldn’t be checked, so it isn’t known yet/);
    });

    test('a document whose link no longer opens its file says what that means for staff, and that Replace fixes it', () => {
        const one = describePreview(report({ files: 2, linked: 2, recordsDeadLink: 1 }));
        assert.ok(one);
        assert.equal(one.canReplace, true);
        assert.equal(one.lines[1], DEAD_ONE, 'said beside the files in use it belongs to');
        assert.ok(describePreview(report({ files: 3, linked: 2, recordsDeadLink: 2 }))?.lines.includes(
            '2 documents’ links no longer open their files. Staff still open the documents — the app opens them with fresh links of its own, and uses these only if that fails. Replacing the links fixes them.'));
        assert.ok(!describePreview(report({ files: 2, linked: 2 }))?.lines.some(l => /no longer opens? (its|their) file/.test(l)));
    });

    test('the server’s own preview of a dead stored link names it, and offers Replace for it (the real module)', async () => {
        const noKey = async () => [{ name: FILES[0], generation: 1, metageneration: 1, metadata: {} }];
        const said = await serverPreview({ [FILES[0]]: noKey }, { huddles: [{ storageUrl: downloadUrl(BUCKET, FILES[0], 'gone') }] });
        assert.equal(said?.canReplace, true, 'Replace is what mends it, so it must be offered');
        assert.ok(said?.lines.includes(DEAD_ONE), said?.lines.join(' / '));
    });
});

describe('describeResult — "Done." only for what was done', () => {
    test('an answer it cannot read is null, and so is a preview’s', () => {
        for (const bad of [null, {}, report(), report({ rotate: true, rotated: -1 }), report({ rotate: true, failed: 'x' })]) {
            assert.equal(describeResult(bad), null, JSON.stringify(bad));
        }
    });

    test('new links and switched-off links are reported, and a clean run is ok', () => {
        const r = describeResult(report({ rotate: true, rotated: 4, cleared: 1 }));
        assert.deepEqual(r, { ok: true, lines: [
            'Done. 4 files have new links, so old copies of their links no longer work.',
            '1 unused file had its link switched off.',
        ] });
        const clearedOnly = describeResult(report({ rotate: true, cleared: 2 }));
        assert.equal(clearedOnly?.lines[0], 'Done. 2 unused files had their links switched off.');
    });

    test('a file left unchanged makes the run not ok, says its old link still works, and asks for another press', () => {
        const r = describeResult(report({ rotate: true, rotated: 2, failed: [{ path: 'huddles/a.pdf', step: 'contract' }] }));
        assert.ok(r);
        assert.equal(r.ok, false);
        assert.equal(r.lines.at(-1), '1 file couldn’t be changed, and its old link still works. Select Replace the links again — it’s safe to run again.');
    });

    test('a run that changed nothing and failed does not begin "Done."', () => {
        const r = describeResult(report({ rotate: true, failed: [{ path: 'a', step: 'expand' }, { path: 'b', step: 'migrate' }] }));
        assert.ok(r);
        assert.equal(r.ok, false);
        assert.ok(!r.lines.some(l => l.startsWith('Done.')), r.lines.join(' / '));
        assert.match(r.lines[0], /^2 files couldn’t be changed, and their old links still work\./);
    });

    test('a run names the unused files from the last day it left working — not a failure, and not "nothing"', () => {
        assert.deepEqual(describeResult(report({ rotate: true, rotated: 3, unlinkedTooNew: 1 })), { ok: true, lines: [
            'Done. 3 files have new links, so old copies of their links no longer work.',
            '1 file from the last day isn’t used by the app, so its link was left working, in case an upload is still saving the document that uses it. Check again tomorrow to finish it.',
        ] });
        assert.deepEqual(describeResult(report({ rotate: true, unlinkedTooNew: 2 })), { ok: true, lines: [
            '2 files from the last day aren’t used by the app, so their links were left working, in case uploads are still saving the documents that use them. Check again tomorrow to finish them.',
        ] });
    });

    test('a run says how many documents whose link no longer opened their file it mended — and nothing of none', () => {
        assert.deepEqual(describeResult(report({ rotate: true, rotated: 2, recordsMended: 1 })), { ok: true, lines: [
            'Done. 2 files have new links, so old copies of their links no longer work.',
            MENDED_ONE,
        ] });
        assert.deepEqual(describeResult(report({ rotate: true, rotated: 3, cleared: 1, recordsMended: 2 }))?.lines, [
            'Done. 3 files have new links, so old copies of their links no longer work.',
            '1 unused file had its link switched off.',
            '2 documents whose links no longer opened their files now have working links.',
        ]);
        // None mended, and an older server that never counts them, say nothing of it.
        for (const r of [report({ rotate: true, rotated: 2, recordsMended: 0 }), report({ rotate: true, rotated: 2 })]) {
            assert.deepEqual(describeResult(r)?.lines, ['Done. 2 files have new links, so old copies of their links no longer work.'],
                `recordsMended: ${JSON.stringify(r.recordsMended)}`);
        }
        assert.ok(!describePreview(report({ files: 1, linked: 1, recordsMended: 1 }))?.lines.some(l => /working link/.test(l)),
            'a preview changes nothing, so it has nothing mended to report');
    });

    test('the server’s own run of a dead stored link says it now has a working link (the real module)', async () => {
        const said = await serverRun({ [FILES[0]]: [] }, { 'huddles/2026-11-12': { storageUrl: downloadUrl(BUCKET, FILES[0], 'gone') } });
        assert.deepEqual(said, { ok: true, lines: ['Done. 1 file has a new link, so old copies of its link no longer work.', MENDED_ONE] });
    });

    test('a file that changed mid-run is said plainly, with what to do — and is not a failure', () => {
        const r = describeResult(report({ rotate: true, rotated: 1, changedDuringRun: 1 }));
        assert.equal(r?.ok, true);
        assert.ok(r?.lines.includes('1 file changed while this ran — a new upload, perhaps — so it was left alone. Check the links again to finish it.'));
        const held = describeResult(report({ rotate: true, rotated: 1, held: 1 }));
        assert.ok(held?.lines.includes('1 file keeps its old link. A document has a link this can’t read, and it may be the one that opens this file.'),
            'a run must not let the admin believe a held file was replaced');
        assert.deepEqual(describeResult(report({ rotate: true })), { ok: true, lines: ['Nothing needed changing.'] });
    });
});

describe('runFailure — "nothing was changed" only where the endpoint said so', () => {
    const UNKNOWN = /^It isn’t known whether it finished\. Select Replace the links again to make sure — running it twice is safe\.$/;

    test('the endpoint’s own 503 says nothing changed; the platform’s 503 proves nothing', () => {
        assert.equal(runFailure(answered(503, JSON.stringify({ error: 'Couldn’t read the documents, so nothing was changed', changed: false }))),
            'Couldn’t read the documents, so nothing was changed. Try again in a minute.');
        // An instance that died halfway through the writes answers 503 too — with the platform's page.
        assert.match(runFailure(answered(503, '<html><body>Service Unavailable</body></html>')), UNKNOWN);
        assert.match(runFailure(answered(503, '{"error":"Service Unavailable"}')), UNKNOWN, 'JSON without changed: false');
        assert.match(runFailure(answered(503, '{"changed":"false"}')), UNKNOWN, 'only the boolean counts');
    });

    test('a timeout, a lost connection or any other 5xx is unknown — never failed, never done', () => {
        const timedOut = Object.assign(new Error('Request timed out after 310s'), { code: FETCH_TIMEOUT_CODE });
        for (const err of [timedOut, new TypeError('Failed to fetch'), answered(500, 'oops'),
            answered(504, 'upstream request timeout'), answered(408, '{"error":"Request Timeout"}')]) {
            const said = runFailure(err);
            assert.match(said, UNKNOWN, String(err.message));
            assert.doesNotMatch(said, /nothing was changed/i);
        }
    });

    test('a request that never left — no sign-in token — changed nothing, and says so rather than "isn’t known"', async () => {
        // Through requestLinkRotation itself, so the answer is about the error it really throws.
        /** @type {any[]} */
        const calls = [];
        /** @type {any} */
        const fetchFn = async (/** @type {any[]} */ ...args) => { calls.push(args); return { ok: true, json: async () => report() }; };
        const err = await requestLinkRotation({ rotate: true, getToken: async () => { throw new Error('Not signed in'); }, fetchFn })
            .then(() => null, (/** @type {any} */ e) => e);
        assert.equal(calls.length, 0, 'a request left');
        assert.equal(runFailure(err),
            'Couldn’t replace the links, so nothing was changed: the request was never sent. Check your connection and try again.');
        assert.equal(checkFailure(err), 'Couldn’t check the links: the request was never sent. Check your connection and try again.');
        // A request that DID leave and then failed may have finished: still unknown.
        assert.match(runFailure(new TypeError('Failed to fetch')), UNKNOWN);
    });

    test('a check that fails changes nothing either way, so it only says what to do', () => {
        assert.equal(checkFailure(answered(403, '{"error":"Forbidden — admin claim required"}')),
            'Couldn’t check the links: this page is no longer signed in as the admin. Sign out, sign back in, then try again.');
        assert.equal(checkFailure(new TypeError('Failed to fetch')),
            'Couldn’t check the links — check your connection and try again.');
    });

    // A check the server ANSWERED blames the server, not the connection (an audit, 18 Dec 2026).
    test('a check the server answered with a 5xx names the server, never the connection', async () => {
        // Through requestLinkRotation, so the error is the one the card really catches.
        const fetchFn = /** @type {any} */ (async () => ({ ok: false, status: 500, text: async () => '{"error":"Could not list the files"}' }));
        const err = await requestLinkRotation({ rotate: false, getToken: async () => 't', fetchFn }).then(() => null, (/** @type {any} */ e) => e);
        assert.equal(checkFailure(err), 'Couldn’t check the links: Could not list the files.');
        assert.equal(checkFailure(answered(503, '{"error":"Couldn’t read the documents, so nothing was changed","changed":false}')),
            'Couldn’t check the links: the server couldn’t read the documents. Try again in a minute.');
        for (const body of ['', '<html><body>Bad gateway</body></html>']) {
            assert.equal(checkFailure(answered(502, body)), 'Couldn’t check the links: the server answered 502. Try again in a few minutes.', body);
        }
    });

    test('a platform page is not read out as a reason — its status is', () => {
        const page = answered(404, '<html><head><title>404 Page not found</title></head><body>Not Found</body></html>');
        assert.equal(checkFailure(page), 'Couldn’t check the links: the server answered 404. Try again in a few minutes.');
        assert.equal(runFailure(page), 'Couldn’t replace the links, so nothing was changed: the server answered 404. Try again in a few minutes.');
    });
});

// ── AN UPDATE WAITS FOR THE ANSWER (an audit, 16 Dec 2026) ─────────────────────────────────────────
// `docLinksRequestInFlight()` is what Operations holds an update's reload, and a way off the page, on. Nothing
// anywhere named it: a lost `_inFlight--` would hold every update reload for good after one Check, and a lost `++`
// would let a release reload the page mid-run, under the only report of what the run did. Through the real card, with
// a fake page and a fetch the test answers by hand.
describe('initDocLinksCard — the page is busy exactly while an answer is out', () => {
    /** A button, or the result box: what the card touches. @returns {any} */
    const fakeEl = () => ({ disabled: false, hidden: false, className: '', textContent: '', children: /** @type {any[]} */ ([]),
        listeners: /** @type {Function[]} */ ([]), append(/** @type {any} */ c) { this.children.push(c); },
        addEventListener(/** @type {string} */ _ev, /** @type {Function} */ fn) { this.listeners.push(fn); },
        focus() {}, fire() { return Promise.all(this.listeners.map(fn => fn())); } });

    const ADMIN = { getIdTokenResult: async () => ({ token: 't' }) };
    /** Wire the card; `answer` is what each request does. @param {(settle: { ok: (r: any) => void, fail: (e: any) => void }) => void} onRequest @param {() => Promise<any>} [whoIsHere] */
    function wire(onRequest, whoIsHere = async () => ADMIN) {
        const els = { docLinksCheckBtn: fakeEl(), docLinksReplaceBtn: fakeEl(), docLinksResult: fakeEl() };
        const saved = globalThis.document;
        globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => /** @type {any} */ (els)[id] ?? null, createElement: fakeEl });
        const fetchFn = /** @type {any} */ (() => new Promise((ok, fail) => onRequest({
            ok: (r) => ok({ ok: true, json: async () => r, text: async () => '' }), fail })));
        initDocLinksCard({ whoIsHere, askToConfirm: async () => true, fetchFn });
        return { els, restore: () => { globalThis.document = saved; } };
    }
    const drain = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

    test('true while a Check is out, false once it has answered — and false after one that threw', async () => {
        /** @type {any} */ let settle;
        const { els, restore } = wire(s => { settle = s; });
        const warn = console.warn; console.warn = () => {};
        try {
            assert.equal(docLinksRequestInFlight(), false, 'premise: nothing out');
            const checked = els.docLinksCheckBtn.fire();
            await drain();
            assert.equal(docLinksRequestInFlight(), true, 'an update could reload the page under the check');
            settle.ok(report({ files: 2, linked: 2 }));
            await checked;
            assert.equal(docLinksRequestInFlight(), false, 'one Check held every update reload for good');
            assert.equal(els.docLinksReplaceBtn.hidden, false, 'premise: Replace is offered');

            const ran = els.docLinksReplaceBtn.fire();
            await drain();
            assert.equal(docLinksRequestInFlight(), true, 'a release would reload the page mid-run');
            settle.fail(new TypeError('Failed to fetch'));
            await ran;
            assert.equal(docLinksRequestInFlight(), false, 'a run that threw left the page busy');
        } finally { console.warn = warn; restore(); }
    });

    // Pressed as the page opened, it read the sign-in before Firebase had restored it and blamed the connection.
    test('a press waits for the sign-in, and one with nobody signed in says that, not the connection', async () => {
        for (const [who, asks, says] of /** @type {Array<[any, number, RegExp|null]>} */ ([
            [ADMIN, 1, null],
            [null, 0, /^Couldn’t check the links: your admin sign-in couldn’t be confirmed on this device\. Sign out, sign back in, then try again\.$/],
        ])) {
            /** @type {(u: any) => void} */ let restored = () => {};
            let requests = 0;
            const { els, restore } = wire(s => { requests++; s.ok(report({ files: 0 })); }, () => new Promise(r => { restored = r; }));
            const warn = console.warn; console.warn = () => {};
            try {
                const checked = els.docLinksCheckBtn.fire();
                await drain();
                assert.equal(requests, 0, 'asked before it knew who was asking');
                restored(who);
                await checked;
                assert.equal(requests, asks);
                if (says) assert.match(els.docLinksResult.children.at(-1).textContent, says);
            } finally { console.warn = warn; restore(); }
        }
    });
});

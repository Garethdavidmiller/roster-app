// @lane unit
/**
 * doc-upload.js — the pure file-type gate (isPdfFile), and the CARD itself, driven.
 *
 * The file-type gate guards every Operations upload (Circular / Newsletter / Huddle): a regression
 * that mis-classifies a file would reject a valid upload or (worse) accept a wrong type past the
 * client gate.
 *
 * The card is driven through a small fake DOM, and where what the
 * admin is TOLD depends on the upload engine, through the REAL `documents-client.js` with fakes only
 * at the Firebase boundary — "the rule tested, the wiring not" is how a card came to say "Upload
 * failed" about a document the engine had just judged may be live.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/doc-upload.test.mjs
 * session.js / roster-data.js are mocked only so the module loads in Node (its Firebase transitive
 * import can't); claim-retry.js, date-format.js, documents-client.js and upload-commit.js are real.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';

mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve() } });
const _realDateFormat = await import('../date-format.js?real');   // spread first: only what is named is replaced
/** The REAL formatISO for the London-day tests below; a fixed date for every other block. formatISO lives
 *  in date-format.js since v29.69, so it is seamed there: a seam left on roster-data.js would replace nothing. */
let _realISO = false;
mock.module('../date-format.js', { namedExports: { ..._realDateFormat,
    formatISO: (/** @type {Date} */ d) => (_realISO ? _realDateFormat.formatISO(d) : '2026-11-10'),
} });

/** The engine huddle.js's firebase-client.js calls reach — set by each Huddle-card test (below). @type {any} */
let _huddleEngine = null;
mock.module('../firebase-client.js', { namedExports: {
    uploadHuddle: (/** @type {any[]} */ ...a) => _huddleEngine.client.uploadHuddle(...a),
    getLatestHuddle: () => _huddleEngine.client.getLatestHuddle(),
    getHuddleFiledOn: (/** @type {string} */ d) => _huddleEngine.client.getHuddleFiledOn(d),
} });

const { isPdfFile, initDocUploadCard, docUploadInFlight } = await import('../doc-upload.js');
const { initHuddleUpload } = await import('../huddle.js');
const claim = await import('../claim-retry.js');
const { buildDocumentClient } = await import('../documents-client.js');
const { resolveUploadCommit } = await import('../upload-commit.js');
const { collection, query, where, orderBy, limit, applyQuery } = await import('../test-fixtures/firebase-sdk/firebase-firestore.mjs');

/** File-like stub. */
const f = (/** @type {string} */ type, /** @type {string} */ name) => ({ type, name });
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('isPdfFile', () => {
    // [the file, expected, label] — a MIME type or the extension (case-insensitive, and it must END the name).
    for (const [file, expected, label] of /** @type {Array<[any, boolean, string]>} */ ([
        [f('application/pdf', 'huddle'), true, 'accepts by MIME type'],
        [f('', 'Daily Huddle.pdf'), true, 'accepts by .pdf extension when the MIME is missing (some browsers)'],
        [f('application/octet-stream', 'plan.PDF'), true, 'accepts by a case-insensitive extension when the MIME is wrong'],
        [f(DOCX_MIME, 'circular.docx'), false, 'rejects a Word file'],
        [f('image/png', 'scan.png'), false, 'rejects an image'],
        [f('', 'notes.txt'), false, 'rejects a text file'],
        [f('', 'pdf-notes.docx'), false, 'does not accept a name that merely CONTAINS "pdf" (must END with .pdf)'],
    ])) {
        test(label, () => { assert.equal(isPdfFile(file), expected); });
    }
});


// ── The card, driven ────────────────────────────────────────────────────────────────────────────

/**
 * A stand-in element: what the card reads and writes, and its listeners, which `fire` runs and
 * awaits. A file input's `value = ''` clears its files, as a browser's does. It does NOT model a
 * disabled control refusing events — a test that fires one is asking what the HANDLER does.
 * @param {string} id
 */
function el(id) {
    /** @type {Record<string, Function[]>} */ const listeners = {};
    const classes = new Set();
    /** @type {any[]} */ let files = [];
    let value = '';
    return {
        id, max: '', textContent: '', className: '', disabled: false,
        get files() { return files; }, set files(v) { files = v; },
        get value() { return value; }, set value(v) { value = v; if (v === '') files = []; },
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c), contains: (/** @type {string} */ c) => classes.has(c) },
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (listeners[t] ||= []).push(fn); },
        dispatchEvent: (/** @type {Event} */ e) => { for (const fn of listeners[e.type] || []) fn(e); return true; },
        fire: (/** @type {string} */ t) => Promise.all((listeners[t] || []).map(fn => fn({ type: t }))),
    };
}

/**
 * Wire one card into a fresh fake page and return its elements.
 * @param {Record<string, any>} cfg  overrides for the card's config — `uploadFn` at least
 */
function card(cfg) {
    const { document: page } = domFrom('<span id="l"></span><p id="fb"></p>');   // the two lines the card writes words into
    const els = { date: el('date'), file: el('file'), label: /** @type {HTMLElement} */ (page.getElementById('l')), btn: el('btn'),
        feedback: /** @type {HTMLElement} */ (page.getElementById('fb')) };
    /** @type {Record<string, any>} */ const byId = { d: els.date, f: els.file, l: els.label, b: els.btn, fb: els.feedback };
    /** @type {any} */ (globalThis).document = {
        getElementById: (/** @type {string} */ id) => byId[id] ?? null,
        createElement: (/** @type {string} */ tag) => page.createElement(tag),
    };
    initDocUploadCard({
        dateId: 'd', fileId: 'f', fileLabelId: 'l', uploadBtnId: 'b', feedbackId: 'fb',
        currentUser: 'Admin', btnLabel: 'Upload Huddle', logPrefix: 'Huddle',
        successMsg: (/** @type {string} */ date) => `Huddle uploaded for ${date} — staff can open it from ☰ → Daily Huddle`,
        ...cfg,
    });
    return els;
}

/** The Huddle card's own elements, on a fresh fake page; `load` answers a script put in its head. @param {(sc: any) => void} [load] */
function huddlePage(load) {
    const { document: page } = domFrom('<span id="huddleFileName"></span>');
    const els = { date: el('huddleDate'), file: el('huddleFileInput'), label: /** @type {HTMLElement} */ (page.getElementById('huddleFileName')), btn: el('huddleUploadBtn'), feedback: el('huddleFeedback') };
    /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => Object.values(els).find(e => e.id === id) ?? null, querySelector: () => null,
        createElement: (/** @type {string} */ tag) => tag === 'script' ? {} : page.createElement(tag), head: { appendChild: load } };
    return els;
}

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31]);
/** A picked PDF, readable as the upload engine reads one. @param {string} name */
const pdf = name => ({ name, type: 'application/pdf', size: PDF.length,
    slice: (/** @type {number} */ a, /** @type {number} */ b) => ({ arrayBuffer: async () => PDF.slice(a, b).buffer }),
    arrayBuffer: async () => PDF.buffer });

/** Choose a file the way the picker does. @param {ReturnType<typeof card>} els @param {any} file */
const pick = (els, file) => { els.file.files = [file]; return els.file.fire('change'); };
const tick = () => new Promise(r => setTimeout(r, 0));

/**
 * The REAL upload engine with a fake Firestore and Storage behind it. `fail(n)` names the error the
 * n-th write (plain or transactional) ends with; `deleted` is what happened to the files.
 * @param {{ fail?: (n: number) => string|null, guardCommit?: (p: Promise<any>) => Promise<any> }} [opts]
 */
function engine(opts = {}) {
    const store = new Map();
    /** @type {string[]} */ const deleted = [];
    /** @type {string[]} */ const uploaded = [];
    let writes = 0;
    const read = (/** @type {any} */ r) => { const v = store.get(r._key); return { exists: () => v !== undefined, data: () => v }; };
    const write = () => { writes++; const code = opts.fail?.(writes); if (code) throw Object.assign(new Error('boom'), { code }); };
    const client = buildDocumentClient({
        db: {}, collections: { huddles: 'huddles', circulars: 'circulars', newsletters: 'newsletters' },
        fs: {
            doc: (/** @type {any} */ _db, /** @type {string} */ c, /** @type {string} */ d) => ({ _key: `${c}/${d}` }),
            getDoc: async (/** @type {any} */ r) => read(r),
            getDocFromServer: async (/** @type {any} */ r) => read(r),   // a refused write is read back from it
            setDoc: async (/** @type {any} */ r, /** @type {any} */ data) => { write(); store.set(r._key, data); },
            runTransaction: async (/** @type {any} */ _db, /** @type {Function} */ fn) => {
                /** @type {any[]} */ const staged = [];
                await fn({ get: async (/** @type {any} */ r) => read(r), set: (/** @type {any} */ r, /** @type {any} */ d) => staged.push([r._key, d]) });
                write();
                for (const [k, d] of staged) store.set(k, d);
            },
            // A query is ANSWERED from the store, by the fake SDK's own rules (docs-notifs-1), so "the newest" a receipt
            // reads is the engine's real latest-document read.
            collection, query, where, orderBy, limit,
            getDocs: async (/** @type {any} */ q) => {
                const rows = [...store.entries()].filter(([k]) => k.startsWith(`${q.col}/`)).map(([k, d]) => [k.slice(q.col.length + 1), d]);
                const docs = applyQuery(/** @type {any} */ (rows), q.constraints).map(([id, d]) => ({ id, data: () => d }));
                return { empty: docs.length === 0, docs, metadata: { fromCache: false } };
            },
            onSnapshot: () => () => {}, serverTimestamp: () => 'TS',
        },
        getStorageSdk: async () => ({
            storage: {}, ref: (/** @type {any} */ _s, /** @type {string} */ path) => ({ path }),
            uploadBytes: async (/** @type {any} */ r) => { uploaded.push(r.path); },
            getDownloadURL: async (/** @type {any} */ r) => `https://example.invalid/${r.path}`,
            deleteObject: async (/** @type {any} */ r) => { deleted.push(r.path); },
        }),
        uploadBytesWithClaimRetry: (/** @type {Function} */ up, /** @type {any} */ r, /** @type {any} */ f, /** @type {any} */ m) => up(r, f, m),
        utils: {
            isDocxUpload: (/** @type {any} */ f) => /\.docx$/i.test(f.name), uploadMimeType: () => 'application/pdf',
            legacyDocPath: (/** @type {string} */ c, /** @type {string} */ d, /** @type {string} */ t) => `${c}/${d}.${t || 'pdf'}`,
            versionedDocPath: (/** @type {string} */ c, /** @type {string} */ d, /** @type {string} */ id, /** @type {string} */ t) => `${c}/${d}-${id}.${t}`,
        },
        resolveUploadCommit, pruneOldDocs: async () => {}, sleep: async () => {},
        ...(opts.guardCommit ? { guardCommit: opts.guardCommit } : {}),
    });
    return { client, store, deleted, uploaded };
}

describe('one upload at a time, per card (cal-docs-4, whole-app review 10 Nov 2026)', () => {
    // The admin picks the wrong Circular, presses Upload, notices, and picks the right one. The card
    // used to come back to life at that pick, so a second upload for the same date ran beside the
    // first; whichever COMMITTED last became the live document, both said "uploaded", and the first
    // to finish ended the card's upload (`docUploadInFlight`) while the other still ran.

    beforeEach(() => claim._resetUnconfirmedWrites());

    /** Start an upload that does not finish until `release()`. */
    async function inFlight() {
        /** @type {Function[]} */ const pending = [];
        let calls = 0;
        const els = card({ uploadFn: () => { calls++; return new Promise(r => pending.push(r)); } });
        await pick(els, pdf('wrong.pdf'));
        const first = els.btn.fire('click');
        await tick();
        return { els, calls: () => calls, release: async () => { pending.forEach(r => r('url')); await first; } };
    }

    test('the file picker is shut while an upload is in flight, and open again once it has its answer', async () => {
        const u = await inFlight();
        assert.equal(u.els.file.disabled, true, 'a new file cannot be picked mid-upload');
        assert.equal(u.els.btn.textContent, 'Uploading…', 'premise: the button says an upload is running');
        await u.release();
        assert.equal(u.els.file.disabled, false, 'and the picker is back once the upload has answered');
        // The card is as it was before the pick: the button's own words, and no file left in it (test audit, 22 Dec 2026 —
        // with the label never put back, a card that had uploaded read "Uploading…" until the page was reloaded).
        assert.equal(u.els.btn.textContent, 'Upload Huddle', 'the button still says an upload is running');
        assert.equal(u.els.file.files.length, 0, 'the uploaded file is still in the picker');
        assert.deepEqual([u.els.label.textContent, u.els.label.classList.contains('visible')], ['', false], 'and still named beside it');
    });

    // The button is disabled while the upload is out, which drops a keyboard onto the page.
    test('the keyboard goes back to Upload after a failure, on to the picker once the file has gone, and never out of another box', async (t) => {
        t.mock.method(console, 'error', () => {});
        for (const [uploadFn, elsewhere, want] of /** @type {Array<[() => Promise<any>, boolean, string|null]>} */ ([
            [async () => { throw new Error('no'); }, false, 'btn'], [async () => 'url', false, 'file'], [async () => 'url', true, null]])) {
            const els = card({ uploadFn }), page = /** @type {any} */ (globalThis).document, body = {};
            /** @type {string[]} */ const focused = [];
            for (const x of /** @type {any[]} */ ([els.btn, els.file])) Object.assign(x, { ownerDocument: page, focus: () => focused.push(x.id) });
            Object.assign(page, { body, activeElement: els.btn });
            await pick(els, pdf());
            const pressed = els.btn.fire('click');
            page.activeElement = elsewhere ? {} : body;
            await pressed;
            assert.deepEqual(focused, want ? [want] : []);
        }
    });

    test('a pick that reaches the card mid-upload changes nothing — Upload stays shut, the label keeps the file in flight', async () => {
        const u = await inFlight();
        assert.equal(u.els.btn.disabled, true);
        await pick(u.els, pdf('right.pdf'));
        assert.equal(u.els.btn.disabled, true, 'the re-pick did not bring Upload back for a second upload');
        assert.equal(u.els.label.textContent, 'wrong.pdf', 'the label still names the file being uploaded');
        await u.release();
    });

    test('a press that reaches the handler mid-upload starts no second upload, and the card stays busy until the one answer', async () => {
        const u = await inFlight();
        const second = u.els.btn.fire('click');
        await tick();
        assert.equal(u.calls(), 1, 'exactly one upload ran');
        assert.equal(docUploadInFlight(), true, 'Operations still sees an upload in flight');
        await u.release();
        await second;
        assert.equal(docUploadInFlight(), false, 'and stops seeing one when it has answered');
        assert.equal(u.els.feedback.textContent, 'Huddle uploaded for 10 November 2026 — staff can open it from ☰ → Daily Huddle');
    });
});

// ── WHAT A PICK LEAVES THE CARD AS (test audit, 22 Dec 2026) ──────────────────────────────────────────────────────────
// `isPdfFile` is tested above and `isDocxUpload` in storage-utils.test.mjs, and nothing drove the card's own use of them: with the type check, the
// size check, or the lines that shut Upload after a refusal deleted from the `change` handler, this file passed. Through
// the handler: what the admin reads, and whether Upload can be pressed.
describe('a pick the card refuses leaves nothing to upload, and says why', () => {
    const MB = 1024 * 1024;
    /** What a pick left: the feedback line, whether Upload can be pressed, the file named beside it, the files held. */
    const state = (/** @type {ReturnType<typeof card>} */ els) => ({ says: els.feedback.textContent, err: /--err/.test(els.feedback.className),
        upload: !els.btn.disabled, named: els.label.classList.contains('visible') ? els.label.textContent : null, held: els.file.files.length });
    /** A card whose Upload starts shut, as the page draws it. @param {Record<string, any>} [cfg] */
    const shutCard = (cfg = {}) => { const els = card({ uploadFn: async () => 'url', ...cfg }); els.btn.disabled = true; return els; };

    test('a PDF or a Word file within the size limit opens Upload and is named beside it', async () => {
        for (const file of [pdf('circular.pdf'), { name: 'circular.docx', type: '', size: 20 * MB }]) {
            const els = shutCard();
            await pick(els, file);
            assert.deepEqual(state(els), { says: '', err: false, upload: true, named: file.name, held: 1 }, file.name);
        }
    });

    // On a phone a long name broke inside a word ("revised.p", then "df"): it may break after its own `_` or `-` (27 Dec 2026).
    test('a long name may break after its own joins, and reads as the file is called', async () => {
        const els = shutCard();
        await pick(els, pdf('Retail_Circular-revised.pdf'));
        assert.deepEqual([els.label.textContent, els.label.innerHTML], ['Retail_Circular-revised.pdf', 'Retail_<wbr>Circular-<wbr>revised.pdf<wbr>']);
        await pick(els, pdf('<b>.pdf'));
        assert.equal(els.label.textContent, '<b>.pdf', 'a name is words, never markup');
    });

    for (const [what, file, cfg, words] of /** @type {Array<[string, any, Record<string, any>, string]>} */ ([
        ['a file of another kind', { name: 'scan.png', type: 'image/png', size: 10 }, {}, 'Please choose a PDF or Word (.docx) file'],
        ['a file over 20 MB', { name: 'big.pdf', type: 'application/pdf', size: 20 * MB + 1 }, {}, 'File too large — maximum 20 MB'],
        ['a Word file on a card that takes PDFs only', { name: 'circular.docx', type: '', size: 10 }, { isAccepted: isPdfFile, rejectTypeMsg: 'Please choose a PDF' }, 'Please choose a PDF'],
    ])) {
        test(`${what} is refused in words, and Upload is shut on it — even after a good pick`, async () => {
            const els = shutCard(cfg);
            await pick(els, pdf('good.pdf'));
            assert.equal(state(els).upload, true, 'premise: a good pick opened Upload');
            await pick(els, file);
            assert.deepEqual(state(els), { says: words, err: true, upload: false, named: null, held: 0 });
        });
    }

    test('a pick cancelled after a good one shuts Upload again, with no file named', async () => {
        const els = shutCard();
        await pick(els, pdf('good.pdf'));
        els.file.files = [];
        await els.file.fire('change');
        assert.deepEqual(state(els), { says: '', err: false, upload: false, named: null, held: 0 });
    });
});

describe('what the admin is told is what the engine decided (cal-docs-12, cal-docs-18, AUTH_AND_SESSIONS 22)', () => {

    beforeEach(() => claim._resetUnconfirmedWrites());

    test('cal-docs-18: the success line spells the date as app copy does, never the ISO key', async (t) => {
        t.mock.method(console, 'warn', () => {});
        const e = engine();
        const els = card({ uploadFn: (/** @type {string} */ d, /** @type {any} */ f, /** @type {string} */ u) => e.client.uploadCircular(d, f, u),
            successMsg: (/** @type {string} */ date) => `Circular uploaded for ${date} — staff can open it from ☰ → Weekly Retail Circular` });
        await pick(els, pdf('circular.pdf'));
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent, 'Circular uploaded for 10 November 2026 — staff can open it from ☰ → Weekly Retail Circular');
        assert.ok(e.store.get('circulars/2026-11-10'), 'and it was filed under the ISO key, as before');
    });

    test('cal-docs-12: a retry that ends on a retriable code is "couldn\'t confirm", never "failed — try again" — and the file is kept', async (t) => {
        t.mock.method(console, 'warn', () => {});
        t.mock.method(console, 'error', () => {});
        // First write `deadline-exceeded` (may have landed), the read says it did not, and the
        // compare-and-set retry then ends `unavailable`. The engine keeps the file because the
        // document may name it — so the card must not call it a failure.
        const e = engine({ fail: n => (n === 1 ? 'deadline-exceeded' : 'unavailable') });
        const els = card({ uploadFn: (/** @type {string} */ d, /** @type {any} */ f, /** @type {string} */ u) => e.client.uploadCircular(d, f, u) });
        await pick(els, pdf('circular.pdf'));
        await els.btn.fire('click');
        assert.equal(els.feedback.firstChild?.textContent,
            'Couldn’t confirm it was saved — the connection dropped. Reload the page to see whether it’s there, and upload again if it isn’t.');
        assert.equal(els.feedback.querySelector('button')?.textContent, 'Reload the page', 'an installed app has no reload of its own');
        assert.deepEqual(e.deleted, [], 'the file the document may name is kept');
        // …and the card is left ready for the admin's next move: Upload back, under its own words, the file still picked.
        assert.equal(els.btn.disabled, false, 'after an upload that did not succeed, Upload stayed shut — a reload is the only way on');
        assert.equal(els.btn.textContent, 'Upload Huddle');
        assert.equal(els.file.files.length, 1, 'the file was dropped, so trying again means finding it again');
    });

    // The three sentences the card itself chooses between when the engine refuses (test audit, 22 Dec 2026): each named
    // code could be renamed, or its sentence dropped, with every test passing — and "try again" after a SUPERSEDED
    // upload is an instruction to overwrite a colleague's newer file.
    for (const [what, error, cfg, words] of /** @type {Array<[string, any, Record<string, any>, string]>} */ ([
        ['somebody else saved a newer file for the date', Object.assign(new Error('late'), { code: 'upload/superseded' }), {},
            'Someone else saved a newer file for this date. Reload the page to see it, then upload again only if yours should replace it.'],
        ['the file is not what its name says', new Error('SIGNATURE_MISMATCH'), {},
            'That file isn’t a valid PDF or Word document — please choose the original file'],
        ['the file is not what its name says, on a card with its own words for it', new Error('SIGNATURE_MISMATCH'), { sigMismatchMsg: 'That isn’t a PDF.' },
            'That isn’t a PDF.'],
        ['no signal', Object.assign(new Error('retry limit'), { code: 'storage/retry-limit-exceeded' }), {}, 'Upload failed — check your connection and try again.'],
        ['refused as nobody it knows', Object.assign(new Error('no'), { code: 'storage/unauthorized' }), {}, 'Upload failed — you may have been signed out. Please sign in again.'],
    ])) {
        test(`a refused upload is worded for what happened: ${what}`, async (t) => {
            t.mock.method(console, 'error', () => {});
            const els = card({ uploadFn: async () => { throw error; }, ...cfg });
            await pick(els, pdf('circular.pdf'));
            await els.btn.fire('click');
            assert.equal(els.feedback.firstChild?.textContent, words);
            assert.equal(!!els.feedback.querySelector('button'), /Reload the page/.test(words), 'the button is there exactly when the words ask for it');
            assert.match(els.feedback.className, /--err/);
        });
    }

    test('signed out mid-upload: told to sign in again, counted by the page\'s gate, and the next upload is refused before it starts', async (t) => {
        t.mock.method(console, 'warn', () => {});
        t.mock.method(console, 'error', () => {});
        let runs = 0;
        const e = engine({ guardCommit: () => Promise.reject(Object.assign(new Error('gone'), { code: claim.SIGNED_OUT_CODE })) });
        const els = card({ whereToCheck: '☰ → Daily Huddle',
            uploadFn: (/** @type {string} */ d, /** @type {any} */ f, /** @type {string} */ u) => { runs++; return e.client.uploadHuddle(d, f, u); } });
        await pick(els, pdf('huddle.pdf'));
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent,
            'You were signed out before this upload was confirmed. Sign in again, then check ☰ → Daily Huddle.',
            'a sign-out is worded as one — not as a dropped connection');
        assert.deepEqual(e.deleted, [], 'the file is kept: the write is held for that account and may yet land');
        // What keeps Operations from reloading under it once the button is back (`_opsBusy`).
        assert.equal(docUploadInFlight(), false, 'the button has come back…');
        assert.equal(claim.hasUnconfirmedWrite(), true, '…and the page still knows a write is unconfirmed');
        // The next upload on this page is refused BEFORE it starts, in the app's one sentence for it.
        await pick(els, pdf('huddle-again.pdf'));
        await els.btn.fire('click');
        assert.equal(runs, 1, 'no second upload ran');
        assert.equal(els.feedback.firstChild?.textContent, claim.UNCONFIRMED_LINE);
    });

    test('without a named place to look, the sign-out line still says what to do', async (t) => {
        t.mock.method(console, 'error', () => {});
        const els = card({ uploadFn: async () => { throw Object.assign(new Error('gone'), { code: claim.SIGNED_OUT_CODE }); } });
        await pick(els, pdf('newsletter.pdf'));
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent, 'You were signed out before this upload was confirmed. Sign in again, then check whether it saved.');
    });
});

// ── A RECEIPT SAYS WHETHER STAFF WILL BE SHOWN IT (whole-app check, 17 Nov 2026) ─────────────────────
// Staff are only ever shown the newest of each kind — every viewer reads the latest date, and the server
// announces nothing older — so an upload dated before one already filed is kept and never offered. Its
// receipt still said "staff can open it". The card now asks for the newest as it uploads.
describe('a receipt says whether staff will be shown the upload', () => {
    beforeEach(() => claim._resetUnconfirmedWrites());
    const CIRCULAR = (/** @type {string} */ date) => `Circular uploaded for ${date} — staff can open it from ☰ → Weekly Retail Circular`;
    /** Upload a Circular dated 10 Nov 2026 (the fake page's today) with the newest of its kind answering `newest`. */
    async function uploadWithNewest(/** @type {() => Promise<any>} */ newest) {
        const els = card({ uploadFn: async () => 'url', noun: 'Circular', newest, successMsg: CIRCULAR });
        await pick(els, pdf('circular.pdf'));
        return els;
    }

    test('a newer one already filed: the receipt says this one is filed and which one staff see', async () => {
        const els = await uploadWithNewest(async () => ({ date: '2026-11-14', storageUrl: 'x' }));
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent,
            'Circular uploaded for 10 November 2026 — but staff are shown the newest one, dated 14 November 2026, so they won’t see this one.');
    });

    for (const [what, newest] of /** @type {Array<[string, any]>} */ ([
        ['it is the newest', { date: '2026-11-03' }],
        ['it replaced the one filed for its date', { date: '2026-11-10' }],
        ['none was filed before', null],
        ['the answer carries no readable date', { date: 'soon' }],
    ])) {
        test(`${what}: the card's own receipt`, async () => {
            const els = await uploadWithNewest(async () => newest);
            await els.btn.fire('click');
            assert.equal(els.feedback.textContent, CIRCULAR('10 November 2026'));
        });
    }

    test('a read that fails costs only the check — the card\'s own receipt, and the upload is not reported as failed', async () => {
        const els = await uploadWithNewest(async () => { throw new Error('offline'); });
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent, CIRCULAR('10 November 2026'));
        assert.match(els.feedback.className, /--ok/);
    });

    test('a read that never answers holds the receipt three seconds at most', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const els = await uploadWithNewest(() => new Promise(() => {}));
        const done = els.btn.fire('click');
        for (let i = 0; i < 20; i++) await Promise.resolve();
        assert.equal(els.feedback.textContent, '', 'premise: still waiting on the read');
        t.mock.timers.tick(3000);
        await done;
        assert.equal(els.feedback.textContent, CIRCULAR('10 November 2026'));
    });

    test('…counted from when it was asked: an upload that itself took three seconds is answered at once', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(v: string) => void} */ let landed = () => {};
        const els = card({ uploadFn: () => new Promise(r => { landed = r; }), noun: 'Circular', newest: () => new Promise(() => {}), successMsg: CIRCULAR });
        await pick(els, pdf('circular.pdf'));
        void els.btn.fire('click');
        for (let i = 0; i < 20; i++) await Promise.resolve();
        t.mock.timers.tick(3000);
        landed('url');
        for (let i = 0; i < 20; i++) await Promise.resolve();
        assert.equal(els.feedback.textContent, CIRCULAR('10 November 2026'), 'the receipt waited another three seconds after the upload landed');
    });

    test('…and an answer slower than that, but in hand when the upload lands, still words the receipt', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(v: any) => void} */ let landed = () => {}, answered = () => {}; let told = null;
        const els = card({ uploadFn: () => new Promise(r => { landed = r; }), noun: 'Newsletter', newest: () => new Promise(r => { answered = r; }), successMsg: CIRCULAR, onUploaded: iso => { told = iso; } });
        await pick(els, pdf('newsletter.pdf'));
        void els.btn.fire('click');
        const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
        await settle(); t.mock.timers.tick(4000); answered({ date: '2026-11-14' });
        await settle(); t.mock.timers.tick(2000); landed('url');
        await settle();
        assert.match(els.feedback.textContent, /staff are shown the newest one, dated 14 November 2026/);
        assert.equal(told, '2026-11-14', 'the ☰ button was told the old date, which can hide it');
    });

    // …AND ONE THAT COMES AFTER THE RECEIPT. A slow read left "Staff will see it" standing over an upload nobody would see.
    for (const [what, meanwhile, corrected] of /** @type {Array<[string, (els: any) => Promise<void>, boolean]>} */ ([
        ['puts the receipt right', async () => {}, true],
        ['says nothing over the next file, already picked', els => pick(els, pdf('next.pdf')), false],
    ])) test(`…and an answer after the receipt ${what}`, async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        /** @type {(v: any) => void} */ let answered = () => {}; /** @type {string[]} */ const told = [];
        const els = card({ uploadFn: async () => 'url', noun: 'Newsletter', newest: () => new Promise(r => { answered = r; }),
            successMsg: CIRCULAR, onUploaded: iso => { told.push(iso); } });
        await pick(els, pdf('newsletter.pdf'));
        const done = els.btn.fire('click');
        const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
        await settle(); t.mock.timers.tick(3000); await done;
        assert.equal(els.feedback.textContent, CIRCULAR('10 November 2026'), 'premise: the receipt stopped waiting');
        await meanwhile(els);
        answered({ date: '2026-11-14' });
        await settle();
        if (corrected) assert.match(els.feedback.textContent, /staff are shown the newest one, dated 14 November 2026/);
        else assert.equal(els.feedback.textContent, '');
        assert.deepEqual(told, corrected ? ['2026-11-10', '2026-11-14'] : ['2026-11-10']);
    });

    // …AND WHAT THE NEWSLETTER'S ☰ BUTTON IS TOLD. The card told it the upload's OWN date, so on a device
    // that had never asked, an old issue filed for the record hid the button — although the receipt had just read a
    // newer issue. Driven through the real recency rule, which is what decides the button.
    test('a back-dated issue tells the ☰ menu the newer one the receipt read, so its button stays', async () => {
        const recency = await import('../newsletter-recency.js');
        const { noteUploaded } = await import('../doc-dates.js');
        const els = card({ uploadFn: async () => 'url', noun: 'Newsletter', newest: async () => ({ date: '2026-11-14' }),
            successMsg: CIRCULAR, onUploaded: (/** @type {string} */ iso) => noteUploaded('newsletter', iso) });
        await pick(els, pdf('newsletter.pdf'));
        els.date.value = '2026-09-01';                           // an old issue, filed for the record —
        await els.date.fire('input');                            // picked, or the card re-defaults it to today
        await els.btn.fire('click');
        assert.match(els.feedback.textContent, /dated 14 November 2026, so they won’t see this one/, 'premise: the receipt read the newer issue');
        assert.equal(recency.newsletterInMenu(new Date(2026, 10, 10)), true,
            'told only the old issue, the device hid the ☰ button for a current one');
    });

    test('the newest of its kind tells `onUploaded` its own date', async () => {
        /** @type {string[]} */ const told = [];
        const els = card({ uploadFn: async () => 'url', noun: 'Newsletter', newest: async () => ({ date: '2026-11-03' }),
            successMsg: CIRCULAR, onUploaded: (/** @type {string} */ iso) => { told.push(iso); } });
        await pick(els, pdf('newsletter.pdf'));
        await els.btn.fire('click');
        assert.deepEqual(told, ['2026-11-10']);
    });
});

// ── THE DATE IS LONDON'S, AND A REFUSED ONE SAYS WHAT IS ALLOWED ───────────────────
// The default date and its cap were the DEVICE's day. A laptop on UTC, between midnight and 01:00 in
// British Summer Time, offered yesterday — and an untouched upload replaced yesterday's document.
describe('the upload date is London’s day, whatever the device’s clock is set to', () => {
    const realNow = Date.now;
    const realTZ = process.env.TZ;
    /** Run `fn` on a device set to UTC, at 00:30 BST on 11 June 2026 (23:30 on the 10th in UTC). */
    async function onUtcDeviceAfterMidnight(/** @type {() => Promise<void>|void} */ fn) {
        _realISO = true;
        process.env.TZ = 'UTC';
        Date.now = () => Date.parse('2026-06-10T23:30:00Z');
        try { await fn(); } finally {
            Date.now = realNow;
            if (realTZ === undefined) delete process.env.TZ; else process.env.TZ = realTZ;
            _realISO = false;
        }
    }

    test('an untouched date is London’s today, and the cap counts from it', async () => {
        await onUtcDeviceAfterMidnight(() => {
            const plain = card({ uploadFn: async () => 'url' });
            assert.equal(plain.date.value, '2026-06-11', 'the device’s day is still the 10th: yesterday’s document would be replaced');
            assert.equal(plain.date.max, '2026-06-11');
            const huddle = card({ uploadFn: async () => 'url', maxDateOffsetDays: 1 });
            assert.equal(huddle.date.value, '2026-06-11');
            assert.equal(huddle.date.max, '2026-06-12', 'the Huddle allows London’s tomorrow');
        });
    });

    // A TAB LEFT OPEN OVERNIGHT (test audit, 22 Dec 2026). The date and its cap are worked out again at every press and
    // every opening of the date picker; with either taken out, an untouched date was filed under YESTERDAY — replacing
    // yesterday's document — and no test said so.
    // Kept past its upload, a picked date filed the next document over the one just uploaded (whole-app check, 25 Dec 2026).
    test('a picked date is for one document: an upload that lands puts it back to today; one that fails keeps it', async (t) => {
        t.mock.method(console, 'error', () => {});
        await onUtcDeviceAfterMidnight(async () => {
            /** @type {string[]} */ const filedUnder = [];
            let fails = true;
            const els = card({ uploadFn: async (/** @type {string} */ d) => { if (fails) throw new Error('blip'); filedUnder.push(d); return 'url'; } });
            let told = 0;
            els.date.addEventListener('date-refreshed', () => { told++; });
            await pick(els, pdf('last-week.pdf'));
            els.date.value = '2026-06-04';
            await els.date.fire('change');
            await els.btn.fire('click');
            assert.equal(els.date.value, '2026-06-04', 'an upload that failed lost its picked date');
            fails = false;
            await els.btn.fire('click');
            assert.deepEqual([els.date.value, told], ['2026-06-11', 1], 'the card still offers the last document’s date, or never told the picker');
            await pick(els, pdf('this-week.pdf'));
            await els.btn.fire('click');
            assert.deepEqual(filedUnder, ['2026-06-04', '2026-06-11'], 'the next document replaced the one just uploaded');
            // Picked while an upload is still out, a date is for the document after it.
            await pick(els, pdf('another.pdf'));
            const sending = els.btn.fire('click');
            els.date.value = '2026-06-05';
            await els.date.fire('change');
            await sending;
            assert.equal(els.date.value, '2026-06-05', 'the date picked for the next document was taken back');
        });
    });

    test('a tab left open past midnight files an untouched date under today, and tells the date picker', async () => {
        _realISO = true;
        let now = Date.parse('2026-11-10T12:00:00Z');
        Date.now = () => now;
        try {
            /** @type {string[]} */ const filedUnder = [];
            const els = card({ uploadFn: async (/** @type {string} */ d) => { filedUnder.push(d); return 'url'; } });
            let told = 0;
            els.date.addEventListener('date-refreshed', () => { told++; });
            assert.deepEqual([els.date.value, els.date.max], ['2026-11-10', '2026-11-10'], 'premise: the card opened on the 10th');
            now = Date.parse('2026-11-11T12:00:00Z');
            await pick(els, pdf('circular.pdf'));
            await els.btn.fire('click');
            assert.deepEqual(filedUnder, ['2026-11-11'], 'the upload was filed under the day the tab was opened, over that day’s document');
            assert.equal(els.date.max, '2026-11-11', 'and today could not be chosen');
            assert.equal(told, 1, 'the date picker’s face was not told the date moved, so it still shows yesterday');
            now = Date.parse('2026-11-12T12:00:00Z');
            els.date.dispatchEvent(/** @type {any} */ ({ type: 'date-picker-opening' }));
            assert.deepEqual([els.date.value, els.date.max], ['2026-11-12', '2026-11-12'], 'the picker opened on the stale day, with today greyed out');
        } finally {
            Date.now = realNow;
            _realISO = false;
        }
    });

    for (const [offset, words] of /** @type {[number|undefined, RegExp][]} */ ([
        [undefined, /^That date is in the future — choose today or an earlier date\.$/],
        [1, /^That date is too far ahead — choose today or tomorrow\.$/],
    ])) {
        test(`a date past the cap is refused in words that say what is allowed (offset ${offset ?? 0})`, async () => {
            await onUtcDeviceAfterMidnight(async () => {
                let calls = 0;
                const els = card({ uploadFn: async () => { calls++; return 'url'; }, maxDateOffsetDays: offset });
                await pick(els, pdf('doc.pdf'));
                els.date.value = '2026-06-20';
                await els.date.fire('change');
                await els.btn.fire('click');
                assert.match(els.feedback.textContent, words);
                assert.equal(calls, 0, 'nothing is uploaded');
            });
        });
    }
});

// ── A HAND UPLOAD ASKS BEFORE IT REPLACES A HUDDLE ALREADY FILED (docs-notifs-2, 18 Dec 2026) ─────────────────────
// The flow files the evening Huddle — TOMORROW's plan — under today, and the card offers today. An admin correcting
// "today's" Huddle that evening replaced the plan staff were about to read, told nothing. The upload is unchanged;
// the card now ASKS first. Driven through the REAL huddle.js, doc-upload.js and documents-client.js, with fakes only
// at the Firebase boundary and at the dialog.
describe('the Huddle card asks before it replaces a Huddle already filed for the date', () => {
    beforeEach(() => claim._resetUnconfirmedWrites());
    const FLOW_EVENING = { date: '2026-11-10', storageUrl: 'https://example.invalid/huddles/2026-11-10-flow.pdf', storagePath: 'huddles/2026-11-10-flow.pdf',
        fileType: 'pdf', uploadedBy: 'power-automate', uploadedAt: { toMillis: () => Date.parse('2026-11-10T19:42:00Z') } };

    /** The real Huddle card on a fake Operations page, over the real engine; `answer` is the admin's reply to each question. */
    function huddleCard(/** @type {{ filed?: any, answer?: boolean }} */ { filed = null, answer = false } = {}) {
        _huddleEngine = engine();
        if (filed) _huddleEngine.store.set(`huddles/${filed.date}`, filed);
        const els = huddlePage();
        /** @type {any[]} */ const asked = [];
        initHuddleUpload({ currentUser: 'G. Miller', askToConfirm: async (/** @type {any} */ q) => { asked.push(q); return answer; } });
        return { els, asked, engine: _huddleEngine };
    }

    test('the flow’s evening Huddle: the admin is told it is tomorrow’s plan, and Cancel replaces nothing', async (t) => {
        t.mock.method(console, 'warn', () => {});
        const { els, asked, engine: e } = huddleCard({ filed: FLOW_EVENING, answer: false });
        await pick(els, pdf('correction.pdf'));
        await els.btn.fire('click');
        assert.equal(asked.length, 1, 'asked once, before anything was sent');
        assert.equal(asked[0].title, 'Replace the Huddle for 10 November 2026?');
        assert.equal(asked[0].message, 'The Huddle email delivered a Huddle for this date at 19:42. It arrived after midday, so it is the plan for '
            + '11 November 2026. Uploading replaces it with your file. If your file is the plan for 11 November 2026, choose that date instead.');
        assert.equal(asked[0].confirmLabel, 'Replace it');
        assert.deepEqual(e.uploaded, [], 'no file went up');
        assert.equal(e.store.get('huddles/2026-11-10'), FLOW_EVENING, 'the flow’s Huddle is untouched');
        assert.equal(els.feedback.textContent, 'Not uploaded — the Huddle already filed for 10 November 2026 is unchanged.');
        assert.equal(els.btn.disabled, false, 'Upload is back');
        assert.equal(els.btn.textContent, 'Upload Huddle');
        assert.equal(els.file.files.length, 1, 'the file stays picked, so another date is one step');
        assert.equal(els.file.disabled, false, 'and the card is open again');
    });

    test('…and Replace it uploads, as an upload always has', async (t) => {
        t.mock.method(console, 'warn', () => {});
        const { els, asked, engine: e } = huddleCard({ filed: FLOW_EVENING, answer: true });
        await pick(els, pdf('correction.pdf'));
        await els.btn.fire('click');
        assert.equal(asked.length, 1);
        assert.equal(e.store.get('huddles/2026-11-10').uploadedBy, 'G. Miller', 'the admin’s file replaced it');
        assert.deepEqual(e.deleted, ['huddles/2026-11-10-flow.pdf'], 'and the replaced file went, as before');
        assert.equal(els.feedback.textContent, 'Huddle uploaded for 10 November 2026 — staff can open it from ☰ →\u00a0Daily Huddle');
    });

    test('nothing filed for the date: no question', async (t) => {
        t.mock.method(console, 'warn', () => {});
        const { els, asked, engine: e } = huddleCard();
        await pick(els, pdf('huddle.pdf'));
        await els.btn.fire('click');
        assert.deepEqual(asked, []);
        assert.ok(e.store.get('huddles/2026-11-10'), 'uploaded');
    });

    test('a read that fails is no reason to stop: no question, and the upload goes ahead as before', async (t) => {
        t.mock.method(console, 'warn', () => {});
        const { els, asked, engine: e } = huddleCard({ filed: FLOW_EVENING });
        e.client.getHuddleFiledOn = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
        await pick(els, pdf('huddle.pdf'));
        await els.btn.fire('click');
        assert.deepEqual(asked, []);
        assert.equal(e.store.get('huddles/2026-11-10').uploadedBy, 'G. Miller');
    });
});

// docs-notifs-16: the newest Huddle a receipt reads is named by the day it PLANS, as every other reader of the latest
// Huddle's date names it — the flow's evening Huddle, filed under the 10th, is the 11th's. A back-dated upload told
// this device's ☰ menu and Operations' row "for 10 Nov", a day early.
describe('a back-dated Huddle’s receipt names the newest by the day it plans', () => {
    beforeEach(() => claim._resetUnconfirmedWrites());
    test('the flow’s evening Huddle is “dated 11 November”, and the ☰ menu is told the 11th', async (t) => {
        t.mock.method(console, 'warn', () => {});
        const { docDate } = await import('../doc-dates.js');
        _huddleEngine = engine();
        _huddleEngine.store.set('huddles/2026-11-10', { date: '2026-11-10', storageUrl: 'https://example.invalid/f.pdf', fileType: 'pdf',
            uploadedBy: 'power-automate', uploadedAt: { toMillis: () => Date.parse('2026-11-10T19:42:00Z') } });
        const els = huddlePage();
        initHuddleUpload({ currentUser: 'G. Miller', askToConfirm: async () => true });
        await pick(els, pdf('old.pdf'));
        els.date.value = '2026-11-09';
        await els.date.fire('input');
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent,
            'Huddle uploaded for 9 November 2026 — but staff are shown the newest one, dated 11 November 2026, so they won’t see this one.');
        assert.equal(docDate('huddle'), '2026-11-11');
    });
});

describe('the card’s replace question, apart from the Huddle (doc-upload.js `replacing`)', () => {
    beforeEach(() => claim._resetUnconfirmedWrites());

    test('a read that never answers holds the upload three seconds at most, then goes ahead without asking', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let calls = 0; let asked = 0;
        const els = card({ uploadFn: async () => { calls++; return 'url'; }, noun: 'Huddle',
            replacing: { filedOn: () => new Promise(() => {}), question: () => ({ title: 't', message: 'm' }), ask: async () => { asked++; return false; } } });
        await pick(els, pdf('huddle.pdf'));
        const done = els.btn.fire('click');
        for (let i = 0; i < 20; i++) await Promise.resolve();
        assert.equal(els.btn.textContent, 'Checking…', 'premise: waiting on the read');
        assert.equal(calls, 0);
        t.mock.timers.tick(3000);
        await done;
        assert.equal(calls, 1);
        assert.equal(asked, 0);
    });

    test('a question that fails to open is not a yes: what is filed stays', async () => {
        let calls = 0;
        const els = card({ uploadFn: async () => { calls++; return 'url'; }, noun: 'Huddle',
            replacing: { filedOn: async () => ({ storageUrl: 'x' }), question: () => ({ title: 't', message: 'm' }),
                ask: async () => { throw new Error('no dialog'); } } });
        await pick(els, pdf('huddle.pdf'));
        await els.btn.fire('click');
        assert.equal(calls, 0, 'it replaced tomorrow’s plan without being told to');
    });

    test('while the question is open the card is shut: a second press starts nothing', async () => {
        /** @type {(v: boolean) => void} */ let reply = () => {};
        let calls = 0;
        const els = card({ uploadFn: async () => { calls++; return 'url'; }, noun: 'Huddle',
            replacing: { filedOn: async () => ({ storageUrl: 'x' }), question: () => ({ title: 't', message: 'm' }),
                ask: () => new Promise(r => { reply = r; }) } });
        await pick(els, pdf('huddle.pdf'));
        const first = els.btn.fire('click');
        for (let i = 0; i < 20; i++) await tick();
        await els.btn.fire('click');
        assert.equal(els.file.disabled, true, 'the picker is shut while the admin decides');
        reply(true);
        await first;
        assert.equal(calls, 1, 'one upload, for the one answer');
    });
});

// ── THE WORD HUDDLE'S PATH (docs-notifs-21) ──────────────────────────────────────────────────────────────────────────
// What a Word Huddle becomes — read in the app, opened as a file, or refused — was tested nowhere: operations-app.test
// mocks huddle.js away. Driven through the real card, with Mammoth faked on `window` as the CDN script puts it there.
describe('a Word Huddle: converted, uploaded as a file, or refused', () => {
    beforeEach(() => claim._resetUnconfirmedWrites());
    const DOCX = new Uint8Array([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00]);
    const docx = (/** @type {number} */ size = DOCX.length) => ({ name: 'huddle.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size,
        slice: (/** @type {number} */ a, /** @type {number} */ b) => ({ arrayBuffer: async () => DOCX.slice(a, b).buffer }), arrayBuffer: async () => DOCX.buffer });

    /** The real Huddle card with `mammoth` as given (absent: its script fails to load). */
    function wordCard(/** @type {any} */ mammoth, /** @type {(sc: any) => void} */ load = sc => setTimeout(() => sc.onerror())) {
        _huddleEngine = engine();
        const els = huddlePage(load);
        /** @type {any} */ (globalThis).window = mammoth ? { mammoth } : {};
        /** @type {any} */ (globalThis).mammoth = mammoth;
        initHuddleUpload({ currentUser: 'G. Miller', askToConfirm: async () => true });
        return els;
    }
    const after = () => { delete (/** @type {any} */ (globalThis)).window; delete (/** @type {any} */ (globalThis)).mammoth; };

    test('converted: the Huddle carries its page', async (t) => {
        t.after(after);
        const els = wordCard({ convertToHtml: async () => ({ value: '<p>plan</p>' }) });
        await pick(els, docx());
        await els.btn.fire('click');
        assert.equal(_huddleEngine.store.get('huddles/2026-11-10').htmlContent, '<p>plan</p>');
    });

    test('over 2 MB: not converted — uploaded to open as a file', async (t) => {
        t.after(after);
        let converted = 0;
        const els = wordCard({ convertToHtml: async () => { converted++; return { value: '<p>x</p>' }; } });
        await pick(els, docx(2 * 1024 * 1024 + 1));
        await els.btn.fire('click');
        assert.equal(converted, 0);
        const filed = _huddleEngine.store.get('huddles/2026-11-10');
        assert.ok(filed && !('htmlContent' in filed), 'filed, with no page');
    });

    test('the converter never arrives: after 30 seconds the file goes up as a file, instead of "Converting…" for ever', async (t) => {
        t.after(after);
        t.mock.method(console, 'error', () => {});
        t.mock.method(console, 'warn', () => {});
        /** @type {() => void} */ let asked = () => {};
        const waiting = new Promise(r => { asked = () => r(undefined); });
        const els = wordCard(null, () => asked());
        await pick(els, docx());
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const pressed = els.btn.fire('click');
        await waiting;
        t.mock.timers.tick(30_000);
        await pressed;
        assert.ok(_huddleEngine.store.get('huddles/2026-11-10'), 'nothing was filed');
    });

    test('the converter cannot be reached: uploaded to open as a file, not refused', async (t) => {
        t.after(after);
        t.mock.method(console, 'error', () => {});
        t.mock.method(console, 'warn', () => {});
        const els = wordCard(null);
        await pick(els, docx());
        await els.btn.fire('click');
        const filed = _huddleEngine.store.get('huddles/2026-11-10');
        assert.ok(filed && !('htmlContent' in filed));
        assert.match(els.feedback.textContent, /^Huddle uploaded for/);
    });

    test('a file the converter cannot read is refused: nothing uploaded, and the card is back', async (t) => {
        t.after(after);
        t.mock.method(console, 'error', () => {});
        const els = wordCard({ convertToHtml: async () => { throw new Error('corrupt'); } });
        await pick(els, docx());
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent, 'Couldn’t read the Word file — make sure it is a valid .docx');
        assert.deepEqual(_huddleEngine.uploaded, []);
        assert.equal(els.btn.disabled, false);
        assert.equal(els.btn.textContent, 'Upload Huddle');
        assert.equal(els.file.disabled, false);
    });
});

describe('a transform that rejects (doc-upload.js, generic)', () => {
    test('"Upload failed", nothing uploaded, and the card is open again', async (t) => {
        t.mock.method(console, 'error', () => {});
        let calls = 0;
        const els = card({ uploadFn: async () => { calls++; return 'url'; }, transform: async () => { throw new Error('boom'); } });
        await pick(els, pdf('x.pdf'));
        await els.btn.fire('click');
        assert.equal(els.feedback.textContent, 'Upload failed — please try again');
        assert.equal(calls, 0);
        assert.equal(els.btn.disabled, false);
        assert.equal(els.file.disabled, false);
        assert.equal(docUploadInFlight(), false, 'the card no longer counts an upload in flight');
    });
});

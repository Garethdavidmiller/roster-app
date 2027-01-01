// @lane functions
/**
 * index-endpoints.test.mjs — the handler that stayed in `functions/index.js`, EXECUTED.
 * Run with: npm run test:functions   (needs firebase-admin/firebase-functions from functions/node_modules)
 *
 * WHY THIS EXISTS. A repo-wide mutation sweep found the two endpoints the v20.55 domain split left in the composition
 * root — `parseRosterPDF` and the staff PIN's `unlockCalendarViewer` — to be the only handlers with NO executing
 * test. `parseRosterPDF`'s admin check reduced to `if (false)` survived both `npm test` and `npm run test:functions`:
 * every holder of a valid ID token for this project — every signed-in member — could then POST any PDF, spend the
 * ANTHROPIC_API_KEY on it, and read the model's account of it back.
 * The PIN exchange's own blocks went with it in the PIN's server release (Nov 2026; DECISIONS.md → "The staff PIN
 * retired"). The lesson stays: a rule can be exemplary and the handler still not CALL it, in the right order, and act
 * on the answer — which only running the handler shows.
 *
 * HOW. `functions/index.js` is not a factory: it is the composition root, and its handlers are defined at load. So
 * the fakes go into `require.cache` BEFORE it is required, and `getAuth`/`getFirestore` resolve a per-test world
 * through a mutable binding — the module is loaded once and every test swaps the world underneath it. Everything
 * between the HTTP boundary and the SDK is real code: the CORS wrapper, the auth ladder, the request reader, the
 * model call and the answer.
 * Every fake RECORDS. "Refused with 403" and "spent the API key and then returned 403" are the same status line, and
 * only the recording tells them apart.
 *
 * ORGANISED BY WHAT A WRONG ANSWER COSTS, not one block per function. One block is wiring rather than this handler's:
 * the origins every browser-called endpoint of index.js grants (CORS).
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { withInventedOnRoster } from '../test-fixtures/invented-members.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);
const require = createRequire(REPO_ROOT_URL);

// The SDK's production-credential probing is silenced the same way functions-surface.test.mjs does
// it; the module's top level only DEFINES endpoints, so requiring it touches no network.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.ANTHROPIC_API_KEY  = 'test-key-never-used';

// ── The fake world ──────────────────────────────────────────────────────────────────────────────

/**
 * The current test's world. `getAuth()`/`getFirestore()` read it at CALL time, which is what lets
 * one load of index.js serve every test — and is also the only option, since a composition root
 * re-required per test would re-register every deployed function.
 */
let W = null;

/** What the lazily-required Anthropic SDK saw, and what it answers. Reset by `build()`. `content`
 *  replaces the whole reply's blocks and `stopReason` its stop_reason; both default to an ordinary
 *  reply carrying `reply` as its one text block. `wire`, when set, is the class the handler gets
 *  INSTEAD of the fake: the real SDK, aimed at a local server (the wire block below). */
const AI = { calls: [], reply: '', throws: null, content: null, stopReason: null, wire: null };

const fnDir = new URL('./functions/', REPO_ROOT_URL).pathname;
const stub = (p, exports) => { require.cache[p] = { id: p, filename: p, loaded: true, exports }; };

// Injected at the MODULAR entry points — since the firebase-admin v14 migration the root export no
// longer carries `auth`/`firestore`, so a fake left there would be required by nobody and this whole
// suite would run against the real SDK while passing.
// THE SERVER ROSTER the handlers read, with this suite's INVENTED colleagues on its CEA list
// (test-fixtures/invented-members.mjs) — MEMBER, and the second row of the shared roster PDF (ROSTER_FIXTURE):
// no colleague is named here, and a leaver breaks nothing.
const MEMBER = 'L. Spexample';
stub(require.resolve('./functions/roster-members.json'), withInventedOnRoster(
    JSON.parse(readFileSync(new URL('functions/roster-members.json', REPO_ROOT_URL), 'utf8')), { cea: [MEMBER, 'S. Siexample'] }));
stub(require.resolve('firebase-admin/app',       { paths: [fnDir] }), { initializeApp: () => ({}) });
stub(require.resolve('firebase-admin/auth',      { paths: [fnDir] }), { getAuth: () => W.auth });
stub(require.resolve('firebase-admin/firestore', { paths: [fnDir] }), {
    getFirestore: () => W.db,
    FieldValue: { serverTimestamp: () => ({ toMillis: () => Date.now() }), increment: (n) => ({ inc: n }) },
    Timestamp:   { fromMillis: (ms) => ({ toMillis: () => ms }) },
});
// The one runtime dependency `parseRosterPDF` lazy-requires. An unstubbed SDK would REFUSE the request for want of a
// real key, so the refusal tests below would pass on the wrong 4xx and the positive control could not exist.
// THE REAL SDK IS KEPT TOO (v25.35), loaded before the fake takes its place in the cache. The fake answers in the
// shape this code EXPECTS, so it can never see the SDK change underneath it: a release that sent another API version,
// altered the request or read a reply differently would leave every fake-backed test green. The handler reads
// `Anthropic` off the module when it runs, so a getter can hand it either class; the wire block hands it the real
// one.
const SDK_PATH = require.resolve('@anthropic-ai/sdk', { paths: [fnDir] });
const { Anthropic: RealAnthropic } = require(SDK_PATH);
class FakeAnthropic {
    constructor(opts) { AI.calls.push({ kind: 'construct', opts }); }
    get messages() {
        return {
            create: async (body) => {
                // The content blocks are recorded, not discarded — "a harness that discards is a harness that cannot
                // see" (CLAUDE.md): the geometry path's whole guarantee is that the model is handed cells rather than
                // the PDF. The base64 document body is dropped on the way in: its TYPE is the fact worth keeping.
                const blocks = ((body && body.messages && body.messages[0] || {}).content || [])
                    .map(b => ({ type: b.type, text: b.type === 'text' ? b.text : undefined }));
                // The request's settings are recorded too (v25.28): a model rejects a request
                // it cannot run with a 400, which no stub raises, so the shape it accepts has to
                // be asserted here or it is not tested at all.
                const { messages: _m, ...settings } = body || {};
                AI.calls.push({ kind: 'create', model: body && body.model, blocks, settings });
                if (AI.throws) throw new Error(AI.throws);
                return {
                    content:     AI.content ?? [{ type: 'text', text: AI.reply }],
                    stop_reason: AI.stopReason ?? 'end_turn',
                };
            },
        };
    }
}
stub(SDK_PATH, {
    get Anthropic() { return AI.wire || FakeAnthropic; },
});

// ── FORCING THE GEOMETRY PATH (v24.12) ─────────────────────────────────────────────────────────
// `parseRosterPDF` has TWO paths and only one was ever executed here. The fixture PDF below is deliberately
// unopenable, so the geometry read fails OPEN and every existing case runs the legacy path — which is why v24.04
// could ship a coordinator that rejected every geometry-path upload with "The AI returned an unexpected format" and
// leave all ~3,000 tests green.
// Taking the real path needs a real roster PDF, and those are staff data that must never enter this repository. So
// the one input that decides the path — `buildCellTable`'s answer — is stubbed, and NOTHING else: the handler, its
// validation, `buildSafeEntries`, the cross-checks and the witness all run for real. `GEO.usable` is flipped per test
// and restored in a `finally`.
const REAL_ROSTER_PROMPT = require('./functions/roster-prompt.js');
const REAL_GRID_READ = require('./functions/roster-grid-read.js');
const GEO = { usable: false, real: false, /** @type {any} */ row: null };
const GEO_ROW = {
    memberName: 'L. Spexample',
    cells: ['', '05:30-11:30', 'RD', 'RD', '05:30-11:30', 'RD', 'RD'],
};
stub(require.resolve('./roster-grid-read', { paths: [fnDir] }), {
    ...REAL_GRID_READ,
    // `GEO.real` hands the call back to the REAL implementation, for the full-path test: with a genuinely openable
    // PDF in the request, `extractRosterGeometry`, `awaitGeometryWithin` and `buildCellTable` ALL run for real. See
    // the "end to end" block at the bottom.
    buildCellTable: (geometry, memberNames) => (GEO.real
        ? REAL_GRID_READ.buildCellTable(geometry, memberNames)
        : GEO.usable
            ? { usable: true, rows: [GEO.row || GEO_ROW], unmatched: [], offSheet: [], reason: '' }
            : { usable: false, rows: [], unmatched: ['forced'], offSheet: [], reason: 'forced off for the legacy-path cases' }),
});

// ── AN EARLY WAIT THAT GAVE UP (import-server-2) ────────────────────────────────────────────────
// `SLOW.early` makes the handler's first wait on the grid read answer `wait-timeout` at once, as the
// real one does after its budget, while the extraction it started runs on for real. Everything after
// it is real, including `settledGeometry`, which waits on that same extraction a second time.
const REAL_GEOMETRY = require('./functions/roster-geometry.js');
const SLOW = { early: false };
stub(require.resolve('./roster-geometry', { paths: [fnDir] }), {
    ...REAL_GEOMETRY,
    awaitGeometryWithin: (/** @type {Promise<any>} */ promise, /** @type {number|undefined} */ ms) => (SLOW.early
        ? Promise.resolve({ available: false, reason: 'wait-timeout', rows: [], pagesRead: 0, pagesRejected: 0 })
        : REAL_GEOMETRY.awaitGeometryWithin(promise, ms)),
});

import { rosterPage, buildPdf, DATES, ROSTER_FIXTURE } from '../test-fixtures/roster-pdf.mjs';

const index = require('./functions/index.js');

/**
 * No Firestore at all. `parseRosterPDF` reads and writes none — the admin approves, then the browser
 * writes — so any collection it reached for would be a change worth failing on.
 */
function makeDb() {
    return {
        collection(name) { assert.fail(`parseRosterPDF reached for Firestore (${name}) — it reads and writes none`); },
        runTransaction() { assert.fail('parseRosterPDF ran a Firestore transaction — it reads and writes none'); },
        batch() { assert.fail('parseRosterPDF batched a Firestore write — it reads and writes none'); },
    };
}

/** Every Auth call the handler makes, in order. */
function makeAuth({ token = { admin: true, name: 'G. Miller', member: 'G. Miller' } } = {}) {
    const ops = [];
    const auth = {
        verifyIdToken: async (bearer, checkRevoked) => {
            ops.push({ op: 'verifyIdToken', bearer, checkRevoked });
            if (!token) throw new Error('token verification failed');
            // Every token says an address, as a real one does, so a refusal is never for want of it.
            return { email: 'g.miller@myb-roster.local', ...token };
        },
    };
    return { auth, ops };
}

/** Stand up one world. Everything the handler can reach comes from here. */
function build(opts = {}) {
    const { auth, ops } = makeAuth(opts);
    W = { auth, db: makeDb() };
    AI.calls.length = 0;
    AI.reply = opts.aiReply ?? AI_REPLY;
    AI.throws = opts.aiThrows ?? null;
    AI.content = opts.aiContent ?? null;
    AI.stopReason = opts.aiStopReason ?? null;
    AI.wire = null;
    return { auth, ops };
}

/**
 * Express-ish response capture.
 *
 * Fuller than it looks necessary: `onRequest` wraps the handler in a Promise that resolves on the
 * response's `finish` event and runs the CORS middleware first, so a plain `{status, json}` stub
 * throws before a line of product code runs.
 */
function makeRes() {
    const out = { code: 200, body: null, headers: {} };
    const res = new EventEmitter();
    let done = false;
    Object.assign(res, {
        status(c) { out.code = c; return res; },
        json(b)   { out.body = b; res.end(); return res; },
        send(b)   { out.body = b; res.end(); return res; },
        setHeader(k, v) { out.headers[k] = v; return res; },
        getHeader(k)    { return out.headers[k]; },
        removeHeader(k) { delete out.headers[k]; return res; },
        set(k, v) { out.headers[k] = v; return res; },
        vary()    { return res; },
        writeHead(c) { out.code = c; return res; },
        end() { if (!done) { done = true; process.nextTick(() => res.emit('finish')); } return res; },
    });
    return { res, out };
}

const withHelpers = (req) => Object.assign(req, {
    url: '/', path: '/', query: {},
    get(h)    { return this.headers[String(h).toLowerCase()]; },
    header(h) { return this.get(h); },
});

/** Invoke an onRequest handler and give back { code, body, headers }. */
async function call(handler, req) {
    const { res, out } = makeRes();
    await handler(req, res);
    return out;
}

// ── parseRosterPDF fixtures ─────────────────────────────────────────────────────────────────────

const WEEK_ENDING = '2026-09-05';                       // a Saturday, as the header demands
const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PARSED_ROW  = {
    memberName: MEMBER,                                   // on the served roster → cea
    Sun: 'BLANK', Mon: '05:30-11:30', Tue: 'RD', Wed: 'RD',
    Thu: '05:30-11:30', Fri: 'RD', Sat: 'RD',
};
const AI_REPLY = JSON.stringify({ columnHeaders: DAY_HEADERS, parsed: [PARSED_ROW] });

// A byte string that passes `fileSignatureMatches(buf, 'pdf')`. The geometry witness will fail to
// open it and fail OPEN, which is its documented behaviour and exactly what a test of the AUTH
// ladder wants: nothing downstream may decide the outcome of a refusal.
const FAKE_PDF_BASE64 = Buffer
    .concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(256, 0x20)])
    .toString('base64');

/**
 * ONE request builder for every parseRosterPDF case, varying only the bearer token.
 *
 * This is what gives the refusals their teeth. A refusal test that quietly sent a malformed body
 * would go on passing with the admin check deleted — it would simply fail one line further down —
 * so every refusal below is asserted against a request the positive control proves is accepted.
 */
const rosterRequest = ({ auth = 'Bearer tok', body = FAKE_PDF_BASE64 } = {}) => withHelpers({
    method: 'POST',
    headers: {
        origin: 'https://myb-roster.web.app',
        ...(auth === null ? {} : { authorization: auth }),
        'x-week-ending': WEEK_ENDING,
        'x-roster-type': 'cea',
    },
    rawBody: Buffer.from(body, 'utf8'),
});
/** A blank page the PDF reader here CAN open, unlike the few bytes above. */
const BLANK_PDF_BASE64 = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF').toString('base64');

const modelCalls = () => AI.calls.filter((c) => c.kind === 'create');


// parseRosterPDF — the cost is somebody else's API key, and the model's reading of their document

describe('parseRosterPDF: only an admin may spend the AI key', () => {
    // The guard is one line and had no test. What it holds back is not a write — this endpoint writes nothing — but
    // an unbounded spend on a secret key, and a general-purpose document reader answering to anyone the project will
    // issue a token to. So every refusal below asserts on the MODEL CALLS, not only the status: returning 403 after
    // asking Claude would satisfy any status-code assertion.

    test('an admin\'s upload really is accepted — the control every refusal below leans on', async () => {
        const { ops } = build();
        const out = await call(index.parseRosterPDF, rosterRequest());

        assert.equal(out.code, 200);
        assert.equal(modelCalls().length, 1, 'the model was asked exactly once');
        assert.equal(out.body.weekEnding, WEEK_ENDING);
        assert.deepEqual(out.body.parsed.map((e) => e.memberName), ['L. Spexample']);
        assert.ok(ops.some((o) => o.op === 'verifyIdToken'));
    });

    test('an ordinary member is refused, and the model is never asked', async () => {
        // The commonest holder of a valid token by a wide margin: every member signed in on the
        // app has one, and it is sitting in their browser.
        const { ops } = build({ token: { name: 'L. Spexample' } });
        const out = await call(index.parseRosterPDF, rosterRequest());

        assert.equal(out.code, 403);
        assert.deepEqual(modelCalls(), [], 'no API key was spent on the way to the refusal');
        assert.deepEqual(ops.map((o) => [o.op, o.bearer]), [['verifyIdToken', 'tok']],
            'the refusal followed one check of the token that was sent');
    });

    test('a manager claim is not enough — only admin', async () => {
        // `manager` writes overrides on members' behalf all day, so it is the tier most plausibly
        // mistaken for "senior enough". It has no business spending the AI key.
        build({ token: { manager: true, name: 'M. Mgrexample' } });
        const out = await call(index.parseRosterPDF, rosterRequest());

        assert.equal(out.code, 403);
        assert.deepEqual(modelCalls(), []);
    });

    test('a falsy-but-present admin claim is not an admin claim', async () => {
        // The check is `!== true` rather than `!token.admin`, and that is deliberate: a claim set
        // to a truthy string by some future provisioning bug must not read as administration.
        build({ token: { admin: 'yes', name: 'L. Spexample' } });
        const out = await call(index.parseRosterPDF, rosterRequest());

        assert.equal(out.code, 403);
        assert.deepEqual(modelCalls(), []);
    });

    test('no bearer token at all is refused before anything is read', async () => {
        const { ops } = build();
        const out = await call(index.parseRosterPDF, rosterRequest({ auth: null }));

        assert.equal(out.code, 401);
        assert.deepEqual(modelCalls(), []);
        assert.deepEqual(ops, [], 'not even a verification attempt — there was nothing to verify');
    });

    test('a token that will not verify is refused', async () => {
        build({ token: null });
        const out = await call(index.parseRosterPDF, rosterRequest());

        assert.equal(out.code, 401);
        assert.deepEqual(modelCalls(), []);
    });

    test('the token is checked for REVOCATION, not merely for signature', async () => {
        // A leaver's — or a compromised admin's — ID token stays cryptographically valid for up to
        // an hour after the account is disabled. checkRevoked is the difference between "was an
        // admin" and "is an admin" on the one endpoint that spends money.
        const { ops } = build();
        await call(index.parseRosterPDF, rosterRequest());

        assert.equal(ops.find((o) => o.op === 'verifyIdToken').checkRevoked, true);
    });

    test('a refusal never reveals what the upload was', async () => {
        // A 403 that echoed the roster type or the week back would turn a refused call into a
        // probe of what the endpoint accepts. It says one thing and stops.
        // (The WORDS are asked too: an `error` that named the week would pass a check of the keys alone.)
        build({ token: { name: 'L. Spexample' } });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.deepEqual(Object.keys(out.body), ['error']);
        assert.ok(out.body.error.length > 0);
        assert.doesNotMatch(out.body.error, /\bcea\b|2026|roster/i);
    });
});

describe('parseRosterPDF: the request is one the model accepts, and its answer is read by type (v25.28)', () => {
    // A model refuses a request it cannot run with a 400, and no stub raises one, so until these
    // were written the request's SETTINGS were tested by nothing: putting back the
    // `{ type: 'disabled' }` Sonnet 5 took would leave every other test here green and fail every
    // upload in production as "Could not reach the AI service". The limits below are the model's
    // own (claude-sonnet-5-5), each a 400 when crossed.
    const settings = () => modelCalls().at(-1).settings;

    test('Sonnet 5.5, with thinking at its lowest setting and nothing beside it', async () => {
        build();
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 200);
        assert.equal(settings().model, 'claude-sonnet-5-5');
        assert.deepEqual(settings().thinking, { type: 'between_tools' },
            '`disabled` is a 400 on Sonnet 5.5, and so is any other field inside `thinking`');
    });

    test('the effort is stated, and at or below the highest `between_tools` allows', async () => {
        build();
        await call(index.parseRosterPDF, rosterRequest());
        assert.ok(['low', 'medium', 'high'].includes(settings().output_config && settings().output_config.effort),
            `effort ${JSON.stringify(settings().output_config)}: xhigh and max are a 400 with between_tools, and an unstated effort is whatever the model's default becomes`);
    });

    test('no sampling settings and no forced tool choice — both refused by the model', async () => {
        build();
        await call(index.parseRosterPDF, rosterRequest());
        for (const key of ['temperature', 'top_p', 'top_k', 'tool_choice']) {
            assert.equal(key in settings(), false, `${key} is sent`);
        }
    });

    test('an answer that opens with a thinking block is still read', async () => {
        build({ aiContent: [{ type: 'thinking', thinking: '' }, { type: 'text', text: AI_REPLY }] });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 200);
        assert.deepEqual(out.body.parsed.map((e) => e.memberName), ['L. Spexample']);
    });

    test('a decline is reported as a decline, not as an unreadable answer to try again', async () => {
        build({ aiContent: [], aiStopReason: 'refusal' });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 502);
        assert.match(out.body.error, /declined/);
        assert.doesNotMatch(out.body.error, /try again/,
            'a retry cannot change a decline, so the message must not send the admin round one');
    });
});

describe('parseRosterPDF through the real SDK: what crosses the wire (v25.35)', () => {
    // Every other parse test hands the handler the fake above, which answers in the shape this code expects and so
    // cannot see the SDK change. These hand it the release functions/package.json pins, aimed at a server on
    // 127.0.0.1 that records what arrives and answers as the API would: nothing leaves the machine and no key is
    // spent.
    // What they alone catch is an SDK release that sends another API version, alters the request on its way out, or
    // hands back a reply the handler then reads differently. Dependabot proposes those releases, and this is what
    // their CI runs.
    const MODEL_REQUEST = REAL_ROSTER_PROMPT.MODEL_REQUEST;
    const wire = { server: null, url: '', requests: [], answer: null };

    before(async () => {
        wire.server = http.createServer((req, res) => {
            let raw = '';
            req.on('data', (chunk) => { raw += chunk; });
            req.on('end', () => {
                wire.requests.push({ method: req.method, path: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
                res.writeHead(wire.answer.status, { 'content-type': 'application/json', 'request-id': 'req_wire' });
                res.end(JSON.stringify(wire.answer.body));
            });
        });
        await new Promise((resolve) => wire.server.listen(0, '127.0.0.1', resolve));
        wire.url = `http://127.0.0.1:${wire.server.address().port}`;
    });
    after(() => new Promise((resolve) => wire.server.close(resolve)));

    /** One world whose SDK is the real one, answering with `answer`. Only the destination is the
     *  test's: the key, the request and the retry policy are all the handler's own. */
    function buildWire(answer) {
        build();
        wire.requests.length = 0;
        wire.answer = answer;
        AI.wire = class extends RealAnthropic {
            constructor(opts) { super({ ...opts, baseURL: wire.url }); }
        };
    }

    /** An ordinary Messages API reply carrying `content`; `extra` overrides any field of it. */
    const reply = (content, extra = {}) => ({ status: 200, body: {
        id: 'msg_wire', type: 'message', role: 'assistant', model: MODEL_REQUEST.model, content,
        stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, ...extra,
    } });

    test('one request, to the Messages endpoint, carrying MODEL_REQUEST unaltered', async () => {
        buildWire(reply([{ type: 'text', text: AI_REPLY }]));
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 200);
        assert.equal(wire.requests.length, 1);
        const [sent] = wire.requests;
        assert.equal(`${sent.method} ${sent.path}`, 'POST /v1/messages');
        const { messages, ...settings } = sent.body;
        assert.deepEqual(settings, MODEL_REQUEST, 'the SDK sent something other than MODEL_REQUEST');
        assert.deepEqual(messages.map((m) => m.role), ['user']);
        assert.deepEqual(messages[0].content.map((b) => b.type), ['document', 'text']);
    });

    test('the API version is the one this request was checked against', async () => {
        buildWire(reply([{ type: 'text', text: AI_REPLY }]));
        await call(index.parseRosterPDF, rosterRequest());
        assert.equal(wire.requests[0].headers['anthropic-version'], '2026-10-21',
            'a new API version changes what the API accepts. Read its migration guide (the claude-api ' +
            'skill, shared/api-version-migration.md) before taking the SDK release that sends it');
    });

    test('a reply that opens with a thinking block is read', async () => {
        buildWire(reply([{ type: 'thinking', thinking: '', signature: 'wire' }, { type: 'text', text: AI_REPLY }]));
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 200);
        assert.deepEqual(out.body.parsed.map((e) => e.memberName), ['L. Spexample']);
    });

    test('a decline is reported as a decline', async () => {
        buildWire(reply([], { stop_reason: 'refusal', stop_details: { type: 'refusal', category: null, explanation: null } }));
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 502);
        assert.match(out.body.error, /declined/);
    });

    // A REFUSAL IS NOT AN OUTAGE (cross-area lead, whole-app check 10 Nov 2026). A retired model id,
    // a request the model will not take, a rejected key: each fails the same way every time, and
    // "Could not reach the AI service — please try again in a moment" sent the admin round a retry
    // that cannot work. roster-prompt.js names the case: a model that rejects a setting "would fail
    // every upload as 'The AI service refused the request (HTTP 400)'" — which is what this checks.
    for (const [status, type] of [[400, 'invalid_request_error'], [401, 'authentication_error'],
        [403, 'permission_error'], [404, 'not_found_error']]) {
        test(`an HTTP ${status} is the AI service refusing, said so, and not worth a retry`, async () => {
            buildWire({ status, body: { type: 'error', error: { type, message: 'refused on the wire' } } });
            const out = await call(index.parseRosterPDF, rosterRequest({ body: BLANK_PDF_BASE64 }));
            assert.equal(out.code, 502);
            assert.match(out.body.error, new RegExp(`refused the request \\(HTTP ${status}\\)`));
            assert.doesNotMatch(out.body.error, /try again in a moment/, 'a permanent refusal told the admin to retry');
            assert.doesNotMatch(out.body.error, /unreadable/, 'a refusal is not an unreadable answer');
            assert.equal(wire.requests.length, 1, `a ${status} was retried, and the same request is refused every time`);
        });
    }

    // …BUT A FILE NOTHING HERE COULD OPEN EITHER is a file to replace, never a fault in the app's code (1 Jan 2027).
    test('a locked or damaged PDF the AI refuses too: the admin is told to make a new copy', async () => {
        buildWire({ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'refused on the wire' } } });
        const out = await call(index.parseRosterPDF, rosterRequest({ body: Buffer.from('%PDF-1.7\nnothing that opens').toString('base64') }));
        assert.equal(out.code, 502);
        assert.match(out.body.error, /^This PDF looks locked or damaged, so it can’t be read\. Open it, save or print it as a new PDF, and choose that one\.$/);
    });

    for (const [status, type] of [[529, 'overloaded_error'], [429, 'rate_limit_error']]) {
        test(`a TRANSIENT HTTP ${status} is still "try again in a moment" — after the SDK's own retries`, async () => {
            buildWire({ status, body: { type: 'error', error: { type, message: 'busy' } } });
            const out = await call(index.parseRosterPDF, rosterRequest());
            assert.equal(out.code, 502);
            assert.match(out.body.error, /Could not reach the AI service — please try again in a moment/,
                `a ${status} clears on its own, and was reported as a refusal`);
            assert.equal(wire.requests.length, 3, 'retried twice before the admin is told');
        });
    }
});

describe('one copy of the request plumbing — the drifted copies\' answers, corrected (functions-core-8)', () => {
    // The body reader and the admin gate were written out five times each and the copies drifted:
    // parseRosterPDF alone refused a lower-case "bearer" (and the retired PIN exchange charged a right
    // PIN posted as a Buffer as a wrong one). request-helpers.js is now the one copy; this runs it
    // through the handler.
    test('parseRosterPDF takes the bearer scheme in any case, as every other admin gate does', async () => {
        build();
        const out = await call(index.parseRosterPDF, rosterRequest({ auth: 'bearer tok' }));
        assert.equal(out.code, 200, `a lower-case scheme answered ${out.code}`);
    });
});

describe('parseRosterPDF: a model that never answers gets the handler\'s answer, not the platform\'s kill', () => {
    // functions-core-7 (whole-app check, 10 Nov 2026). The SDK gives a call like this ten minutes
    // per attempt and two retries, inside a function the platform ends at 120 s — so on a stall the
    // platform killed the request first and the admin saw the page's "Unexpected error" fallback,
    // never the handler's own answer. The handler now holds the whole call (attempts and the SDK's
    // waits between them) to one deadline measured from the request's arrival.
    // A REAL SDK against a server that accepts the request and never answers. `AbortSignal.timeout`
    // is wrapped to record the deadline the handler asks for and to make it fire in 150 ms, so the
    // test exercises the real arithmetic and the real SDK's abort without waiting a minute and a half.
    const stall = { server: null, url: '', sockets: new Set() };
    before(async () => {
        stall.server = http.createServer(() => { /* accepts, never answers */ });
        stall.server.on('connection', (s) => { stall.sockets.add(s); s.on('close', () => stall.sockets.delete(s)); });
        await new Promise((resolve) => stall.server.listen(0, '127.0.0.1', resolve));
        stall.url = `http://127.0.0.1:${stall.server.address().port}`;
    });
    after(() => {
        for (const s of stall.sockets) s.destroy();
        return new Promise((resolve) => stall.server.close(resolve));
    });

    test('the call is held to a deadline that leaves the function time to answer, and says so', async () => {
        build();
        AI.wire = class extends RealAnthropic {
            constructor(opts) { super({ ...opts, baseURL: stall.url }); }
        };
        const asked = [];
        const realTimeout = AbortSignal.timeout;
        AbortSignal.timeout = (ms) => { asked.push(ms); return realTimeout.call(AbortSignal, 150); };
        let out = null;
        let bound;
        try {
            const pending = call(index.parseRosterPDF, rosterRequest()).then((o) => { out = o; });
            // Bounded: on a handler with no deadline this would otherwise wait out the SDK's ten minutes.
            await Promise.race([pending, new Promise((resolve) => { bound = setTimeout(resolve, 5_000); })]);
        } finally {
            clearTimeout(bound);
            AbortSignal.timeout = realTimeout;
        }
        assert.equal(asked.length, 1, 'the model call carried no deadline of its own');
        const limitMs = index.parseRosterPDF.__endpoint.timeoutSeconds * 1000;
        const { GEOMETRY_WAIT_BUDGET_MS } = require('./functions/roster-geometry.js');
        assert.ok(asked[0] >= 60_000, `a ${asked[0]} ms deadline would cut off an ordinary read (~15 s, slower under load)`);
        assert.ok(asked[0] + GEOMETRY_WAIT_BUDGET_MS + 5_000 <= limitMs,
            `a ${asked[0]} ms deadline leaves the post-model geometry wait and the answer no room inside ${limitMs} ms`);
        assert.ok(out, 'the handler did not answer when its deadline passed');
        assert.equal(out.code, 502);
        assert.match(out.body.error, /did not answer in time/);
    });
});

// ── THE PDF PATH: a pick goes where its question goes (whole-app review, Nov 2026) ─────────────
// The column cross-check files each two-way pick under the day it flagged, and the Sunday repair
// runs after it and can move the whole row a day right. The reply below is the "lazy copy" shape the
// pipeline's comments describe: a left-shifted row read, a column scan copied from it everywhere but
// an honest Sunday, and a Sunday scan that saw the cell empty. The cross-check flags Sunday alone;
// the repair moves that question to Monday. The RESPONSE is what the review reads, so the pick must
// arrive filed under Monday — under Sunday it pointed at a rest day, and Monday offered nothing.
describe('parseRosterPDF — the PDF path keeps a moved question answerable', () => {
    test('the pick for a flagged Sunday arrives under the Monday the repair moved it to', async () => {
        const row = { memberName: 'L. Spexample', Sun: '05:30-11:30', Mon: 'RD', Tue: 'RD', Wed: '05:30-11:30', Thu: 'RD', Fri: 'RD', Sat: 'BLANK' };
        const columnScan = Object.fromEntries(DAY_HEADERS.map(h => [h, { 'L. Spexample': h === 'Sun' ? 'BLANK' : row[h] }]));
        const warn = console.warn; console.warn = () => {};
        let out;
        try {
            build({ aiReply: JSON.stringify({ columnHeaders: DAY_HEADERS, parsed: [row], columnScan, sundayScan: { 'L. Spexample': 'BLANK' } }) });
            out = await call(index.parseRosterPDF, rosterRequest());
        } finally { console.warn = warn; }
        assert.equal(out.code, 200);
        const [sun, mon] = out.body.dates;
        const shifts = out.body.parsed[0].shifts;
        assert.equal(shifts[sun], 'RD', 'the Sunday is the rest day the scan saw');
        assert.match(shifts[mon], /^UNKNOWN\|05:30-11:30 or Rest day\?/, 'the question is on Monday');
        assert.deepEqual(out.body.choices[`L. Spexample|${mon}`], ['05:30-11:30', 'RD'], 'and so is its pick');
        assert.equal(out.body.choices[`L. Spexample|${sun}`], undefined, 'nothing points at the Sunday');
    });
});

// ── A CORRECTLY READ WEEK STAYS ON ITS OWN DAYS (import-server-1, whole-app fix, Nov 2026) ───────
// The Sunday repair moved a correctly read week a day right when the Sunday slot held something the
// row read never claimed: the cross-check's question about a column scan that misread the empty
// Sunday, or an empty Sunday the row read wrote as "-". roster-parse-helpers.test.mjs drives the
// helpers in this handler's order; this drives the handler, so a call that stopped handing the
// repair the cross-check's picks — the one record of what the row read gave — fails here. The fake
// PDF fails the grid open, so no witness stands behind the repair: the worst case.
describe('parseRosterPDF — a correctly read week comes back on its own days', () => {
    const ROW = { memberName: 'L. Spexample', Sun: 'BLANK', Mon: '05:30-11:30', Tue: '06:30-12:30', Wed: 'RD',
        Thu: '07:30-13:30', Fri: '08:30-14:30', Sat: 'BLANK' };
    const reply = (/** @type {any} */ row, /** @type {string} */ colSunday) => JSON.stringify({
        columnHeaders: DAY_HEADERS, parsed: [row], sundayScan: { 'L. Spexample': 'BLANK' },
        columnScan: Object.fromEntries(DAY_HEADERS.map(h => [h, { 'L. Spexample': h === 'Sun' ? colSunday : ROW[h] }])),
    });
    for (const [label, row, colSunday] of [
        ['the column scan misread the empty Sunday as a shift', ROW, '10:00-18:00'],
        ['the row read wrote the empty Sunday as "-"', { ...ROW, Sun: '-' }, 'BLANK'],
    ]) {
        test(`${label}: Monday to Saturday as printed`, async () => {
            const warn = console.warn; console.warn = () => {};
            let out;
            try {
                build({ aiReply: reply(row, colSunday) });
                out = await call(index.parseRosterPDF, rosterRequest());
            } finally { console.warn = warn; }
            assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
            const week = out.body.dates.map((/** @type {string} */ d) => out.body.parsed[0].shifts[d]);
            assert.deepEqual(week.slice(1, 6), ['05:30-11:30', '06:30-12:30', 'RD', '07:30-13:30', '08:30-14:30'],
                'a day late — the Sunday repair moved a week the row read had right');
            assert.match(week[6], /^UNKNOWN\|no Saturday cell was read/, 'the empty Saturday is still the question it was');
        });
    }
});

// ── A NAME GIVEN TWICE, THE EMPTY ROW FIRST (import-server-5, whole-app fix, Nov 2026) ──────────
// A real Dispatch sheet prints an EMPTY placeholder row above the same member's real row. A model
// matching both to the one name returned the placeholder first, and the response carried six "no
// cell was read" questions for a member whose week was on the page. The name comes from the
// generated roster, so the case tracks the roster rather than going stale with one person.
// …AND THE REVIEW IS TOLD (import-dup, whole-app fix, Nov 2026). The other row's only trace was a log line, so the
// admin had no reason to check that person against the PDF. `duplicateMembers` names each member the model
// listed more than once, judged against the same roster list as `missingMembers`.
describe('parseRosterPDF — a member the model listed twice: the real row stands, and the review is told', () => {
    const DISPATCHER = require('./functions/roster-members.json').dispatcher[0];
    const EMPTY = { memberName: DISPATCHER, ...Object.fromEntries(DAY_HEADERS.map(h => [h, 'BLANK'])) };
    const REAL  = { memberName: DISPATCHER, Sun: 'BLANK', Mon: '06:00-14:00', Tue: '06:00-14:00', Wed: 'RD',
        Thu: 'RD', Fri: '14:00-22:00', Sat: '14:00-22:00' };
    /** One reply through the real handler, with its log silenced. */
    const parse = async (/** @type {any[]} */ rows, rosterType = 'cea') => {
        const warn = console.warn; console.warn = () => {};
        try {
            build({ aiReply: JSON.stringify({ columnHeaders: DAY_HEADERS, parsed: rows }) });
            const req = rosterRequest();
            req.headers['x-roster-type'] = rosterType;
            return await call(index.parseRosterPDF, req);
        } finally { console.warn = warn; }
    };

    for (const [label, sent] of /** @type {Array<[string, any[]]>} */ ([['the empty row first', [EMPTY, REAL]], ['an empty row either side', [EMPTY, REAL, EMPTY]]])) {
        test(`${label}: the member's real week arrives, once, and the member is named, once`, async () => {
            const out = await parse(sent, 'dispatcher');
            assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
            const rows = out.body.parsed.filter((/** @type {any} */ e) => e.memberName === DISPATCHER);
            assert.equal(rows.length, 1, 'one member, one row');
            assert.deepEqual(out.body.dates.slice(1).map((/** @type {string} */ d) => rows[0].shifts[d]),
                ['06:00-14:00', '06:00-14:00', 'RD', 'RD', '14:00-22:00', '14:00-22:00']);
            assert.deepEqual(out.body.duplicateMembers, [DISPATCHER]);
            assert.ok(!out.body.missingMembers.includes(DISPATCHER), 'listed twice is not missing');
        });
    }

    test('control: a read that lists every member once names nobody', async () => {
        const out = await parse([PARSED_ROW]);
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(out.body.duplicateMembers, []);
    });

    test('control: a name no roster lists, given twice, is not named — it is not on the review', async () => {
        const stray = { ...PARSED_ROW, memberName: 'Q. Notonroster' };
        const out = await parse([PARSED_ROW, stray, stray]);
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(out.body.parsed.map((/** @type {any} */ e) => e.memberName), ['L. Spexample']);
        assert.deepEqual(out.body.duplicateMembers, []);
    });

    // buildSafeEntries keys a row by its TRIMMED name, so these two rows are one member to it and it
    // skipped the second. The response has to agree, or the review is silent about a skipped row.
    test('a name repeated with a stray space is the same member, and the first row with shifts stood', async () => {
        const out = await parse([PARSED_ROW, { ...PARSED_ROW, memberName: ' L. Spexample ', Mon: '06:30-12:30' }]);
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(out.body.duplicateMembers, ['L. Spexample']);
        assert.equal(out.body.parsed.length, 1, 'one member, one row');
        assert.equal(out.body.parsed[0].shifts[out.body.dates[1]], '05:30-11:30', 'the first row that was not empty');
    });
});

// ── THE SHEET'S OWN WEEK, THROUGH THE HANDLER (import-server-2; the owner supplied a sheet, 10 Nov 2026) ──
// A whole week out is the one misplacement the day-drift layers cannot see, and the sheet prints its
// own week ("Week Ending:" and a DD/MM/YYYY date, above the grid). These send a REAL openable PDF —
// synthetic: the shared fixture plus that heading — so the real extractor reads it, and the handler
// must decide before the model is asked anything. WEEK_ENDING, the week chosen, is 2026-09-05.
describe('parseRosterPDF — a sheet printed for another week is refused before the model runs', () => {
    const withHeading = (/** @type {string} */ printed) => {
        const page = rosterPage(ROSTER_FIXTURE);
        page.push('BT /F1 9 Tf 635 760 Td (Week Ending:) Tj ET', `BT /F1 9 Tf 712 760 Td (${printed}) Tj ET`);
        return buildPdf([page]);
    };
    const send = async (/** @type {Buffer} */ pdf) => {
        /** @type {string[]} */
        const logs = [];
        const warn = console.warn;
        console.warn = (...a) => logs.push(a.join(' '));
        try {
            build();
            const req = rosterRequest();
            req.rawBody = Buffer.from(pdf.toString('base64'), 'utf8');
            return { out: await call(index.parseRosterPDF, req), logs };
        } finally { console.warn = warn; }
    };

    test('a heading for another week refuses the whole read, naming both weeks, and the model is never asked', async () => {
        const { out } = await send(withHeading('12/09/2026'));
        assert.equal(out.code, 409, JSON.stringify(out.body).slice(0, 300));
        assert.equal(out.body.error, 'This roster is for the week ending Saturday 12 September 2026, but you chose the week ending '
            + 'Saturday 5 September 2026. Choose the week this roster is for, then select Read roster again.');
        assert.equal(out.body.sheetWeekEnding, '2026-09-12');
        assert.equal(out.body.parsed, undefined, 'nothing reaches the review');
        assert.equal(modelCalls().length, 0, 'the model was asked to read a week the admin did not choose');
    });

    test('the heading for the week chosen lets the read go on as before', async () => {
        const { out } = await send(withHeading('05/09/2026'));
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.equal(out.body.sheetWeek, 'match');
        assert.equal(modelCalls().length, 1);
    });

    test('no heading that can be read fails OPEN: the read goes on, and the log says the check did not run', async () => {
        for (const [label, pdf] of /** @type {Array<[string, Buffer]>} */ ([
            ['no heading', buildPdf([rosterPage(ROSTER_FIXTURE)])],
            ['a heading date that is not a Saturday', withHeading('11/09/2026')],
            ['a PDF pdfjs cannot open', Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(256, 0x20)])],
        ])) {
            const { out, logs } = await send(pdf);
            assert.equal(out.code, 200, `${label}: ${JSON.stringify(out.body).slice(0, 200)}`);
            assert.ok(logs.some(l => l.includes('the sheet\'s own week was not checked')), `${label}: the log does not say so`);
            assert.equal(out.body.sheetWeek, 'unread', `${label}: the review is not told`);
        }
    });

    // The early wait gives up on a slow PDF, and its fail-open answer holds no heading. The grid read
    // is asked again once the model has answered (`settledGeometry`), and so is the sheet's week: a
    // refusal then has spent one model call, but nothing has been written.
    test('an early wait that gave up asks again once the read settles, and still refuses another week', async () => {
        SLOW.early = true;
        try {
            const { out, logs } = await send(withHeading('12/09/2026'));
            assert.equal(out.code, 409, JSON.stringify(out.body).slice(0, 300));
            assert.equal(out.body.sheetWeekEnding, '2026-09-12');
            assert.match(out.body.error, /^This roster is for the week ending Saturday 12 September 2026, but you chose the week ending Saturday 5 September 2026\. /);
            assert.equal(out.body.parsed, undefined, 'nothing reaches the review');
            assert.equal(modelCalls().length, 1, 'the early check could not run, so the model was asked');
            assert.ok(logs.some(l => l.includes('the sheet\'s own week was not checked')), 'the early check does not say it did not run');
            assert.ok(logs.some(l => l.includes('REFUSED: the sheet says week ending 2026-09-12')), 'the settled check does not say why');
        } finally { SLOW.early = false; }
    });

    test('…and lets the week chosen through', async () => {
        SLOW.early = true;
        try {
            const { out } = await send(withHeading('05/09/2026'));
            assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
            assert.equal(out.body.sheetWeek, 'match', 'read late, and still told to check a week that was checked');
            assert.equal(modelCalls().length, 1);
        } finally { SLOW.early = false; }
    });
});


// ── A MEETING, AND "NOT AVAILABLE", THROUGH THE WHOLE HANDLER (v25.38) ──────────────────────────
// The owner's two rulings of 6 Nov 2026 — "MTG should always be other (with the meeting flavour)"
// and "NA and NS should be treated as rest days" — tested where the review meets them: the RESPONSE,
// on both paths. Each was wrong in a different place. A meeting broke in `normaliseShift`, which
// every path calls; NA and NS were decided by the day in `buildSafeEntries`, the column cross-check
// and the grid read's rest test. A helper test proves the rule and cannot see which of those the
// production line actually goes through, so this runs the line.
describe('parseRosterPDF — a meeting and "not available" come back as the review must read them', () => {
    // Week ending Sat 5 Sep 2026, so Sunday is 30 Aug.
    const WANT = {
        '2026-08-30': ['RD', 'a Sunday NS is the rest day'],
        '2026-08-31': ['MEET', 'the MEET the prompt asks for is a meeting, not an unreadable cell'],
        '2026-09-01': ['MEET 10:00-14:00', 'a meeting printed with its times keeps them, and stays a meeting'],
        '2026-09-02': ['RD', 'a weekday NA is a rest day — not Absent'],
        '2026-09-03': ['RD', 'a weekday NS is a rest day too'],
        '2026-09-04': ['MEET RDW 09:00-11:00', 'a rest-day meeting with its times'],
        '2026-09-05': ['RD', 'N/A is the NA it spells'],
    };
    const check = (/** @type {any} */ out) => {
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        const shifts = out.body.parsed[0].shifts;
        for (const [date, [want, why]] of Object.entries(WANT)) assert.equal(shifts[date], want, `${date}: ${why}`);
    };

    test('on the PDF path', async () => {
        const row = { memberName: 'L. Spexample', Sun: 'NS', Mon: 'MEET', Tue: '10:00-14:00 MTG', Wed: 'NA',
                      Thu: 'NS', Fri: 'MEET RDW 09:00-11:00', Sat: 'N/A' };
        const warn = console.warn; console.warn = () => {};
        try {
            build({ aiReply: JSON.stringify({ columnHeaders: DAY_HEADERS, parsed: [row] }) });
            check(await call(index.parseRosterPDF, rosterRequest()));
        } finally { console.warn = warn; }
    });

    test('on the grid path, from the printed cells themselves', async () => {
        check(await onGridPath(['NS', 'MTG', '10:00-14:00 | MTG', 'NA', 'NS', '09:00-11:00 | MTG RDW', 'N/A']));
    });
});

// ── THE GRID PATH: NO MODEL AT ALL ─────────────────────────────────────────────────────────────
/** One request with the grid placing this one member's cells, Sunday first. The model would answer with a throw. */
async function onGridPath(/** @type {string[]} */ cells = GEO_ROW.cells) {
    GEO.usable = true;
    GEO.row = { memberName: 'L. Spexample', cells };
    const { warn, log } = console;
    /** @type {string[]} */
    const lines = [];
    console.warn = console.log = (...a) => { lines.push(a.join(' ')); };
    try {
        build({ aiThrows: 'the model was asked' });
        const out = await call(index.parseRosterPDF, rosterRequest());
        return { ...out, log: lines.join('\n') };
    } finally {
        Object.assign(console, { warn, log });
        GEO.usable = false;
        GEO.row = null;
    }
}

describe('parseRosterPDF — where the grid places everyone, the cells are read and no AI is asked', () => {
    test('each day is what its own cell prints, on the day it is printed, and the model is never called', async () => {
        const out = await onGridPath(['08:00-16:00 | CEA 3', '05:30-11:30 | CEA 4', '14:30-22:00 | CEA 9 RDW', 'AL', 'SC', 'RD', 'DISP TRG']);
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(Object.values(out.body.parsed[0].shifts), ['08:00-16:00', '05:30-11:30', 'RDW|14:30-22:00', 'AL', 'SICK', 'RD', 'TRG']);
        assert.deepEqual(Object.keys(out.body.parsed[0].shifts), DATES);
        assert.deepEqual(AI.calls, [], 'the AI was asked about a sheet the grid had already placed');
    });

    test('the review is told there was nothing to cross-check, repeat or choose between', async () => {
        const { body } = await onGridPath();
        assert.equal(body.crossCheck, 'not-applicable', "'unavailable' would send the admin to check every day by hand");
        assert.deepEqual([body.choices, body.duplicateMembers, body.geometryRefused], [{}, [], []]);
    });

    test('an empty weekday and a cell no rule reads are questions; a blank Sunday is a rest day', async () => {
        const out = await onGridPath(['', '', 'Medical', 'RD', 'RD', 'RD', 'RD']);
        const [sun, mon, tue] = Object.values(out.body.parsed[0].shifts);
        assert.equal(sun, 'RD');
        assert.match(mon, /^UNKNOWN\|no Monday cell was read/);
        assert.equal(tue, 'UNKNOWN|MEDICAL');
        assert.match(out.log, /2 of 7 cells empty or not recognised/);
        assert.doesNotMatch(out.log, /Medical/i, 'the log quoted a cell');
    });

    test('the AI path still requires columnHeaders', async () => {
        build({ aiReply: JSON.stringify({ parsed: [PARSED_ROW] }) });   // GEO.usable stays false
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 502,
            'a legacy-path reply with no columnHeaders was accepted — there IS a header row on that '
            + 'path and nothing else decides the day');
    });
});

// ── END TO END: A REAL PDF, THE REAL EXTRACTOR, THE REAL HANDLER (v24.15) ───────────────────────
// The blocks above stub `buildCellTable`; `roster-geometry.test.mjs` proves the extractor alone. Neither
// asks whether the two AGREE, and once they did not: every sheet the grid placed was rejected with every
// test green. So here nothing between the HTTP boundary and the model is stubbed.
// THE PDF CARRIES THE WHOLE CEA ROSTER. `buildCellTable` is all or nothing: a member PRINTED but not placed (a wrong
// initial here) sends the read to the AI, which is how the second half reaches that path with a real grid to be judged by.
describe('end to end: a real PDF through the real extractor and the real handler', () => {
    const CEA = require('./functions/roster-members.json').cea;
    /** A page's rows, as tall as fit between the vertical rules (y 100..800) however many people the roster holds. */
    const fitted = (/** @type {string[][]} */ rows) => /** @type {const} */ ([rows, { top: 800, rowH: Math.min(25, Math.floor(700 / rows.length)) }]);
    const FIRST = ['', 'RD', '06:20-14:20', '06:20-14:20', 'RD', '07:00-16:00', '07:00-15:00'];   // an EMPTY Sunday
    const OTHERS = ['08:00-16:00', 'RD', 'RD', '08:00-16:00', '08:00-16:00', '08:00-16:00', '08:00-16:00'];

    /** The sheet and the request, with nothing stubbed but the model. `rows`: [name, ...seven cells]. */
    const upload = async (/** @type {string[][]} */ rows, opts = {}) => {
        GEO.real = true;
        try {
            build({ aiThrows: 'the model was asked', ...opts });
            const req = rosterRequest();
            const pdf = buildPdf([rosterPage(...fitted([['Sunday', ...DAYS], ...rows]))]);
            req.rawBody = Buffer.from(pdf.toString('base64'), 'utf8');
            return await call(index.parseRosterPDF, req);
        } finally {
            GEO.real = false;
        }
    };
    const sheet = (/** @type {string[]} */ names) => names.map((n) => [n, ...(n === CEA[0] ? FIRST : OTHERS)]);

    test('every member\'s week is what their own row prints, with no AI — an empty Sunday included', async () => {
        const out = await upload(sheet(CEA));
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 400));
        assert.deepEqual(AI.calls, []);
        assert.deepEqual(out.body.parsed.map((/** @type {any} */ e) => e.memberName).sort(), [...CEA].sort());
        for (const { memberName, shifts } of out.body.parsed) {
            const want = memberName === CEA[0] ? ['RD', ...FIRST.slice(1)] : OTHERS;
            assert.deepEqual(DATES.map(d => shifts[d]), want, memberName === CEA[0] ? 'the first member' : 'another member');
        }
        assert.equal(out.body.geometry.status, 'complete');
        assert.deepEqual(out.body.geometryRefused, [], 'the grid refused a row it had itself placed');
    });

    // SOMEBODY NOT ON THIS WEEK'S SHEET (owner, 24 Dec 2026): one colleague not printed on the CEA sheet sent everybody to
    // the AI, which asked about rest days the sheet prints. There is no row to have missed, so the rest are read here.
    test('a member off the sheet is named as missing, and everybody else is still read from the cells, with no AI', async () => {
        const out = await upload(sheet(CEA.slice(0, -1)));
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(AI.calls, []);
        assert.deepEqual(out.body.missingMembers, [CEA.at(-1)]);
        assert.deepEqual(DATES.map(d => out.body.parsed.find((/** @type {any} */ e) => e.memberName === CEA[1]).shifts[d]), OTHERS);
        assert.equal(out.body.geometry.status, 'complete');
    });

    // THE WRONG GRADE CHOSEN (functions/roster-sheet-grade.js; owner, 25 Dec 2026). The AI was handed the chosen grade's names for a sheet printing none of
    // them, and told to match the closest.
    describe('a sheet for another grade than the one chosen', () => {
        const STAFF = require('./functions/roster-members.json'), LABEL = { cea: 'CEA / Bilingual', ces: 'CES', dispatcher: 'Dispatchers' };
        const sent = async (/** @type {string[]} */ names, /** @type {string} */ chosen, /** @type {string[][]} */ after = []) => {
            GEO.real = true;
            const logs = [], warn = console.warn; console.warn = (...a) => logs.push(a.join(' '));
            try {
                build({ aiReply: JSON.stringify({ columnHeaders: DAYS, parsed: [said(STAFF[chosen][0], OTHERS)] }) });
                const req = rosterRequest(); req.headers['x-roster-type'] = chosen;
                req.rawBody = Buffer.from(buildPdf([rosterPage(...fitted([['Sunday', ...DAYS], ...names.map(n => [n, ...OTHERS])])), ...after]).toString('base64'), 'utf8');
                return { out: await call(index.parseRosterPDF, req), logs };
            } finally { GEO.real = false; console.warn = warn; }
        };
        for (const chosen of /** @type {const} */ (['cea', 'ces', 'dispatcher'])) for (const printed of /** @type {const} */ (['cea', 'ces', 'dispatcher'])) {
            if (chosen === printed) continue;
            test(`${LABEL[printed]} sent as ${LABEL[chosen]}: refused at once, naming both, and no AI is asked`, async () => {
                const { out, logs } = await sent(STAFF[printed], chosen);
                assert.equal(out.code, 409, JSON.stringify(out.body).slice(0, 300));
                assert.deepEqual(out.body, { error: `This looks like the roster for ${LABEL[printed]}, but you chose ${LABEL[chosen]}. `
                    + `Change the roster type to ${LABEL[printed]}, then select Read roster.` });
                assert.deepEqual(AI.calls, []);
                assert.ok(logs.some(l => l.includes('REFUSED: This looks like')), 'the log does not say why');
            });
        }
        test('a page that is only a picture hides nothing: the pages that were read still say whose roster it is', async () => {
            const { out } = await sent(STAFF.ces, 'cea', [['q 500 0 0 700 50 50 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \x80 EI Q']]);
            assert.deepEqual([out.code, AI.calls], [409, []]);
        });
        test('the early wait that gave up asks again once the read settles, and still refuses it', async () => {
            SLOW.early = true;
            try {
                const { out } = await sent(STAFF.ces, 'cea');
                assert.deepEqual([out.code, out.body.parsed], [409, undefined]);
                assert.equal(modelCalls().length, 1, 'premise: the early check had nothing to go on');
            } finally { SLOW.early = false; }
        });
        test('each roster type is named as the upload form’s own list names it, so "Change the roster type to …" can be followed', () => {
            const list = /<select\b[^>]*\bid="rosterType"[\s\S]*?<\/select>/.exec(readFileSync(new URL('operations.html', REPO_ROOT_URL), 'utf8'))?.[0] ?? '';
            assert.deepEqual(require('./functions/roster-sheet-grade.js').ROSTER_GRADES, LABEL);
            assert.deepEqual(LABEL, Object.fromEntries([...list.matchAll(/<option value="(\w+)">([^<]+)</g)].map(m => [m[1], m[2]])));
        });
        test('never on a guess: half of another grade, a quarter of the chosen one, or a sheet nobody is on is read as before', async () => {
            for (const [why, names] of /** @type {Array<[string, string[]]>} */ ([
                ['half of another grade', STAFF.ces.slice(0, Math.floor(STAFF.ces.length / 2))],
                ['another grade, and a quarter of the chosen one', [...STAFF.ces, ...STAFF.cea.slice(0, Math.ceil(STAFF.cea.length / 4))]],
                ['strangers', ['Q. Strangerexample', 'Z. Ghostexample']],
            ])) assert.equal((await sent(names, 'cea')).out.code, 200, why);
        });
    });

    // THE WITNESS'S PLACE IN THE HANDLER, on the AI path. `applyGeometryWitness` is proved in its own suite and the
    // review's use of `geometryRefused` in the client's; these prove the lines joining them. The last member's row prints
    // a wrong initial, so the AI reads the sheet, and reads a SHIFT in the first member's empty Sunday — a row a day out.
    const printed = CEA.slice(0, -1);
    const unplaced = ['Q. ' + CEA.at(-1).replace(/^\S+\s+/, ''), ...OTHERS];
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const said = (/** @type {string} */ memberName, /** @type {string[]} */ cells) => ({ memberName, ...Object.fromEntries(cells.map((c, i) => [DAYS[i], c || 'BLANK'])) });
    const aiReply = (/** @type {string} */ firstSunday, extra = [], /** @type {string[]} */ second = OTHERS) => JSON.stringify({ columnHeaders: DAYS,
        parsed: [said(CEA[0], [firstSunday, ...FIRST.slice(1)]), ...printed.slice(1).map((/** @type {string} */ n) => said(n, n === CEA[1] ? second : OTHERS)), ...extra] });

    test('a member printed but not placed sends it to the AI, and is named as missing', async () => {
        const out = await upload([...sheet(printed), unplaced], { aiThrows: null, aiReply: aiReply('') });
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.equal(modelCalls().length, 1);
        assert.ok(modelCalls()[0].blocks.some((/** @type {any} */ b) => b.type === 'document'), 'the AI was not given the PDF');
        assert.deepEqual(out.body.missingMembers, [CEA.at(-1)]);
        assert.deepEqual(out.body.geometryRefused, [], 'nothing refused on a week read as printed');
    });

    test('a printed rest day the AI calls empty is read from the PDF, not asked about', async () => {
        const out = await upload([...sheet(printed), unplaced], { aiThrows: null, aiReply: aiReply('', [], [OTHERS[0], 'RD', '', ...OTHERS.slice(3)]) });
        assert.deepEqual(DATES.map(d => out.body.parsed.find((/** @type {any} */ e) => e.memberName === CEA[1]).shifts[d]), OTHERS);
    });

    test('a day the AI reads as something else than its cell prints reaches the review as a question, with both readings to pick from', async () => {
        const out = await upload([...sheet(printed), unplaced], { aiThrows: null, aiReply: aiReply('', [], [OTHERS[0], '22:00-06:00', ...OTHERS.slice(2)]) });
        const { shifts } = out.body.parsed.find((/** @type {any} */ e) => e.memberName === CEA[1]);
        assert.match(shifts[DATES[1]], /^UNKNOWN\|22:00-06:00 was read here, but the PDF’s own cell says /);
        assert.deepEqual({ ...out.body.choices }, { [`${CEA[1]}|${DATES[1]}`]: ['22:00-06:00', OTHERS[1]] });
        assert.deepEqual(DATES.slice(2).map(d => shifts[d]), OTHERS.slice(2));
    });

    test('a shift the AI reads where the sheet prints an empty cell is refused, and the response names the member', async () => {
        const out = await upload([...sheet(printed), unplaced], { aiThrows: null, aiReply: aiReply('06:20-14:20') });
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(out.body.geometryRefused, [CEA[0]]);
    });

    test('a refused row under a name that is on no roster is not named back to the browser', async () => {
        const GHOST = 'Z. Ghostexample';   // drawn, like the first member, with an empty Sunday
        const rows = [...sheet(printed), unplaced]; rows.splice(1, 0, [GHOST, ...FIRST]);
        const out = await upload(rows, { aiThrows: null, aiReply: aiReply('06:20-14:20', [said(GHOST, ['06:20-14:20', ...FIRST.slice(1)])]) });
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(out.body.geometryRefused, [CEA[0]]);
        assert.ok(!JSON.stringify(out.body).includes(GHOST), 'the unknown name is nowhere in the response');
    });
});

// ── The Sunday repair, through the handler (v24.28 review) ─────────────────────────────────────
// `settleDisputedSundays` is a SECOND call placed after the witness, so the helper tests cannot see
// the wiring: delete the call and every one of them stays green. These drive the legacy path (the
// fake PDF fails the grid open, so the witness does not run) and assert on the days RETURNED.
describe('parseRosterPDF: a left-shifted row is repaired or sent to review, never written a day out', () => {
    const SUN = '2026-08-30';
    const reply = (row) => JSON.stringify({ columnHeaders: DAY_HEADERS, parsed: [{ memberName: 'L. Spexample', ...row }],
        sundayScan: { 'L. Spexample': 'BLANK' } });
    const DRIFTED = { Sun: '05:30-11:30', Mon: 'RD', Tue: 'RD', Wed: '05:30-11:30', Thu: 'RD', Fri: 'RD' };

    test('an empty Saturday reported as BLANK is the trailing slot — the week is realigned', async () => {
        build({ aiReply: reply({ ...DRIFTED, Sat: 'BLANK' }) });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 200);
        const s = out.body.parsed[0].shifts;
        assert.deepEqual(['2026-08-30', '2026-08-31', '2026-09-03', '2026-09-05'].map(d => s[d]),
            ['RD', '05:30-11:30', '05:30-11:30', 'RD']);
    });

    test('an occupied Saturday leaves Sunday a QUESTION when the grid could not look at it', async () => {
        build({ aiReply: reply({ ...DRIFTED, Sat: '06:00-14:00' }) });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 200);
        assert.match(out.body.parsed[0].shifts[SUN], /^UNKNOWN\|05:30-11:30 was read for Sunday/,
            'a disputed Sunday the witness did not check must reach the admin, not be written either way');
    });

    // import-server-3 (whole-app check, 10 Nov 2026). Whether the roster HAS a Sunday column was the
    // one header test written out by hand — exactly "sun" or "sunday" — beside `headerToDayIndex`, the
    // single source every other layer resolves headers through. Dated headers ("Sun 30/08") were mapped
    // to the right days everywhere else, and the Sunday repair alone switched itself off.
    test('the same drifted week with DATED headers is realigned too', async () => {
        const dated = DAY_HEADERS.map((h, i) => `${h} ${String(30 + i > 31 ? 30 + i - 31 : 30 + i).padStart(2, '0')}/${30 + i > 31 ? '09' : '08'}`);
        const relabel = (/** @type {Record<string, string>} */ row) =>
            Object.fromEntries(Object.entries(row).map(([k, v]) => [dated[DAY_HEADERS.indexOf(k)], v]));
        build({ aiReply: JSON.stringify({ columnHeaders: dated,
            parsed: [{ memberName: 'L. Spexample', ...relabel({ ...DRIFTED, Sat: 'BLANK' }) }],
            sundayScan: { 'L. Spexample': 'BLANK' } }) });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 200, JSON.stringify(out.body));
        const s = out.body.parsed[0].shifts;
        assert.deepEqual(['2026-08-30', '2026-08-31', '2026-09-03', '2026-09-05'].map(d => s[d]),
            ['RD', '05:30-11:30', '05:30-11:30', 'RD'], `headers ${dated.join(', ')} switched the Sunday repair off`);
    });
});

// ── EVERY ENDPOINT A BROWSER CALLS ANSWERS ONLY THE APP'S OWN ORIGINS (test audit, 7 Nov 2026) ─────
// `cors: ADMIN_FUNCTION_ORIGINS` is defence in depth — each endpoint's own token and claim checks
// are the real control — but it is the line that stops another site's page reading these answers in
// a signed-in member's browser, and nothing tested it: `cors: true` on the public reset request (or on
// the retired PIN exchange), or a foreign origin added to the allowlist, left all five Functions suites green.
// These go through the REAL `onRequest` wrapper loaded above, whose CORS middleware runs before any
// product code, so a preflight shows exactly what the deployed endpoint would grant.
describe('CORS: only the app\'s own origins are granted', () => {
    // DERIVED, never listed: every HTTP endpoint index.js exports, but the one Power Automate calls server to server.
    // A new endpoint joins this block by being exported — a hand list let one ship with nothing checking its CORS.
    const SERVER_TO_SERVER = new Set(['ingestHuddle']);
    const BROWSER_CALLED = Object.keys(index).filter((n) => index[n]?.__endpoint?.httpsTrigger && !SERVER_TO_SERVER.has(n));
    const APP_ORIGINS = ['https://garethdavidmiller.github.io', 'https://myb-roster.web.app', 'https://myb-roster.firebaseapp.com'];
    const preflight = (origin) => withHelpers({
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
    });
    const granted = (out) => {
        const k = Object.keys(out.headers).find((h) => h.toLowerCase() === 'access-control-allow-origin');
        return k ? out.headers[k] : undefined;
    };

    test('guard the guard — the derivation finds the endpoints the browser is known to call', () => {
        for (const name of ['parseRosterPDF', 'getDocumentUrl', 'setupRosterAuth', 'requestPasswordReset']) {
            assert.ok(BROWSER_CALLED.includes(name), `${name} is not among the derived endpoints: ${BROWSER_CALLED}`);
        }
        assert.ok(index.ingestHuddle?.__endpoint?.httpsTrigger, 'ingestHuddle is no longer an HTTP endpoint — the exclusion is stale');
    });

    for (const name of BROWSER_CALLED) {
        test(`${name}: a page on another site is granted nothing, and the app's own origin is`, async () => {
            const foreign = await call(index[name], preflight('https://evil.example'));
            const g = granted(foreign);
            assert.ok(g !== 'https://evil.example' && g !== '*', `${name} granted a foreign origin: ${g}`);
            // The positive control: without it a harness that dropped every header would pass the line above.
            const own = await call(index[name], preflight('https://myb-roster.web.app'));
            assert.equal(granted(own), 'https://myb-roster.web.app', `${name} refused the app's own origin`);
        });
    }

    test('ingestHuddle is server-to-server (Power Automate) and grants no browser origin at all', async () => {
        for (const origin of ['https://evil.example', ...APP_ORIGINS]) {
            assert.equal(granted(await call(index.ingestHuddle, preflight(origin))), undefined, origin);
        }
    });

    test('the allowlist is exactly the three places the app is served from', () => {
        // Adding a hosting domain is a deliberate change: add it here, to ADMIN_FUNCTION_ORIGINS, and to
        // the GCP API-key referrer allowlist in the same change (CLAUDE.md → the API key note).
        const src = require('node:fs').readFileSync(require.resolve('./functions/index.js'), 'utf8');
        const m = /const ADMIN_FUNCTION_ORIGINS = \[([^\]]*)\]/.exec(src);
        assert.ok(m, 'ADMIN_FUNCTION_ORIGINS not found');
        const listed = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
        assert.deepEqual(listed, [...APP_ORIGINS].sort());
    });
});

describe('parseRosterPDF refuses a request it cannot place on the right days, before the model is asked (whole-app check)', () => {
    // Each refusal had no test: deleting any one of these checks left every suite green. The week-ending check is one of the
    // defences against a week written onto the wrong days (.claude/rules/roster-import.md). Each request below differs from
    // the accepted one (`rosterRequest`, the positive control above) in ONE thing.
    const variant = (/** @type {Record<string, string>} */ headers, body = FAKE_PDF_BASE64) => {
        const req = rosterRequest();
        return Object.assign(req, { headers: { ...req.headers, ...headers }, rawBody: Buffer.from(body, 'utf8') });
    };
    for (const [what, req, status, error] of [
        ['a week ending on a Friday', () => variant({ 'x-week-ending': '2026-09-04' }), 400, /Saturday/],
        ['an impossible date', () => variant({ 'x-week-ending': '2026-02-29' }), 400, /valid calendar date/],
        ['a roster type it does not know', () => variant({ 'x-roster-type': 'guard' }), 400, /Roster-Type/],
        ['bytes that are not a PDF', () => variant({}, Buffer.from('not a pdf at all, just words').toString('base64')), 400, /not a valid PDF/],
    ]) {
        test(`${what}: refused (${status}), and the model is never asked`, async () => {
            build();
            const out = await call(index.parseRosterPDF, /** @type {() => any} */ (req)());
            assert.equal(out.code, status);
            assert.match(String(out.body?.error), /** @type {RegExp} */ (error));
            assert.equal(modelCalls().length, 0);
        });
    }
});

describe('parseRosterPDF refuses a body it cannot read and an answer it cannot place (mutation audit, Dec 2026)', () => {
    // Each check below could be deleted with every suite green: the request then failed one line further
    // down under ANOTHER check's message, or — for the charset check, the empty-roster check and the
    // column mapping — went on to spend the model call or to place a week by headers nobody could read.
    // So each case asserts the refusal's OWN message as well as its status. Each request differs from
    // the accepted one (`rosterRequest`) in ONE thing.
    const withBody = (/** @type {string} */ body) => Object.assign(rosterRequest(), { rawBody: Buffer.from(body, 'utf8') });

    for (const [what, body, error] of /** @type {Array<[string, string, RegExp]>} */ ([
        ['an empty body', '', /^Request body is empty$/],
        // Buffer.from(…, 'base64') SKIPS what it cannot decode, so without the charset check this decodes to
        // "%PDF-1" — a valid signature — and the model is asked about a body nobody sent as base64.
        ['a body that is not base64', 'JVBERi0x!!!', /^Body must be valid base64$/],
        // One base64 character decodes to no bytes at all.
        ['a body that decodes to nothing', 'A', /^Decoded PDF is empty$/],
    ])) {
        test(`${what}: refused (400) under its own reason, and the model is never asked`, async () => {
            build();
            const out = await call(index.parseRosterPDF, withBody(body));
            assert.equal(out.code, 400);
            assert.match(String(out.body?.error), error);
            assert.equal(modelCalls().length, 0);
        });
    }

    test('a PDF over the 20 MB limit is refused (413) before the model is asked, though its base64 fits the body cap', async () => {
        // The raw-body cap (the file cap in base64, and a little over) is the looser of the two, so a decoded PDF just over 20 MB reaches
        // this check — and only this check stands between it and the model.
        build();
        const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(20 * 1024 * 1024 + 1024, 0x20)]);
        const out = await call(index.parseRosterPDF, withBody(pdf.toString('base64')));
        assert.equal(out.code, 413);
        assert.match(String(out.body?.error), /^File exceeds 20 MB limit$/);
        assert.equal(modelCalls().length, 0);
    });

    test('a roster type with nobody on it is refused before the model is asked — no names, nothing to match', async () => {
        // The served roster is the cached stub index.js required; emptied for this test only.
        const served = require('./functions/roster-members.json');
        const kept = served.dispatcher;
        served.dispatcher = [];
        try {
            build();
            const req = withBody(FAKE_PDF_BASE64);
            req.headers['x-roster-type'] = 'dispatcher';
            const out = await call(index.parseRosterPDF, req);
            assert.equal(out.code, 400);
            assert.match(String(out.body?.error), /no staff list for this roster type \(dispatcher\), so nothing was read/);
            assert.equal(modelCalls().length, 0, 'the model was asked to read a roster for nobody');
        } finally {
            served.dispatcher = kept;
        }
    });

    test('an answer whose rows are not a list is the AI\'s unexpected format — not "no recognisable staff"', async () => {
        build({ aiReply: JSON.stringify({ columnHeaders: DAY_HEADERS, parsed: { [MEMBER]: PARSED_ROW } }) });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 502);
        assert.match(String(out.body?.error), /^The AI returned an unexpected format/);
    });

    // The LEGACY path places every day by the header the model reported over its column. A header no day
    // rule reads, or two columns claiming one day, leaves a column with no certain day — refused whole,
    // never placed by a guess (.claude/rules/roster-import.md → Day drift).
    for (const [what, headers, error] of /** @type {Array<[string, string[], RegExp]>} */ ([
        ['a column header that names no day', ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Duty'], /unrecognised column header: "Duty"/],
        ['two columns claiming one day', ['Sun', 'Mon', 'Mon', 'Wed', 'Thu', 'Fri', 'Sat'], /duplicate day columns/],
    ])) {
        test(`legacy path, ${what}: refused (502) under the column mapping's own reason`, async () => {
            const row = { memberName: MEMBER, ...Object.fromEntries(headers.map((h, i) => [h, i % 2 ? '05:30-11:30' : 'RD'])) };
            build({ aiReply: JSON.stringify({ columnHeaders: headers, parsed: [row] }) });   // GEO.usable stays false
            const out = await call(index.parseRosterPDF, rosterRequest());
            assert.equal(out.code, 502, `a week was answered (${out.code}) from columns no day rule could place`);
            assert.match(String(out.body?.error), error);
        });
    }
});

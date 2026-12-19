// @lane functions
/**
 * index-endpoints.test.mjs — the handler that stayed in `functions/index.js`, EXECUTED.
 * Run with: npm run test:functions   (needs firebase-admin/firebase-functions from functions/node_modules)
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * A repo-wide mutation sweep found the two endpoints the v20.55 domain split deliberately left in
 * the composition root — `parseRosterPDF` and the staff PIN's `unlockCalendarViewer` — to be the
 * only handlers in the estate with NO executing test at all. The one that matters here survived both
 * `npm test` and `npm run test:functions`:
 *
 *   · `parseRosterPDF`'s admin check reduced to `if (false)`. Every holder of a valid ID token for
 *     this project — every signed-in member — could then POST any PDF, spend the ANTHROPIC_API_KEY
 *     on it, and read the model's account of it back.
 *
 * The PIN exchange's own blocks (its fail-closed throttle, its two ceilings, the claim it minted)
 * went with it in the PIN's server release (Nov 2026; DECISIONS.md → "The staff PIN retired"). The
 * lesson they taught stays: a rule can be exemplary and the handler still not CALL it, in the right
 * order, and act on the answer — which only running the handler shows.
 *
 * ── HOW ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * `functions/index.js` is not a factory: it is the composition root, and its handlers are defined
 * at load. So the fakes go into `require.cache` BEFORE it is required, and `getAuth`/`getFirestore`
 * resolve a per-test world through a mutable binding — the module is loaded once and every test
 * swaps the world underneath it. Everything between the HTTP boundary and the SDK is real code:
 * the CORS wrapper, the auth ladder, the request reader, the model call and the answer.
 *
 * Every fake RECORDS. "Refused with 403" and "spent the API key and then returned 403" are the same
 * status line, and only the recording tells them apart.
 *
 * ORGANISED BY WHAT A WRONG ANSWER COSTS, not one block per function.
 *
 * The LAST block is wiring rather than a handler of this file's (test audit, 7 Nov 2026): the one
 * line here that decides whether the Overtime retention purge deletes, run through the real export.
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
// The one runtime dependency `parseRosterPDF` lazy-requires. Faking it is not merely about avoiding
// a network call: an unstubbed SDK would REFUSE the request for want of a real key, so the
// refusal tests below would pass on the wrong 4xx and the positive control could not exist at all.
//
// THE REAL SDK IS KEPT TOO (v25.35), loaded before the fake takes its place in the cache. The fake
// answers in the shape this code EXPECTS the SDK to hand back, so it can never see the SDK change
// underneath it: a release that sent another API version, altered the request or read a reply
// differently would leave every fake-backed test green. The handler reads `Anthropic` off the module
// when it runs, so a getter can hand it either class; the wire block hands it the real one.
const SDK_PATH = require.resolve('@anthropic-ai/sdk', { paths: [fnDir] });
const { Anthropic: RealAnthropic } = require(SDK_PATH);
class FakeAnthropic {
    constructor(opts) { AI.calls.push({ kind: 'construct', opts }); }
    get messages() {
        return {
            create: async (body) => {
                // The content blocks are recorded, not discarded — "a harness that discards is
                // a harness that cannot see" (CLAUDE.md). Without this nothing could assert
                // WHICH input the model was handed, and the geometry path's whole guarantee is
                // that it is handed cells rather than the PDF. The base64 document body is
                // dropped on the way in: its TYPE is the fact worth keeping, and storing a few
                // hundred KB per call is not.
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
//
// `parseRosterPDF` has TWO paths and only one of them was ever executed here. The fixture PDF below
// is deliberately unopenable, so the geometry read fails OPEN and every existing case runs the
// legacy path — which is why v24.04 could ship a coordinator that rejected every geometry-path
// upload with "The AI returned an unexpected format" and leave all ~3,000 tests green.
//
// Taking the real path needs a real roster PDF, and those are staff data that must never enter this
// repository. So the one input that decides the path — `buildCellTable`'s answer — is stubbed, and
// NOTHING else is: the handler, its validation, `buildSafeEntries`, the cross-checks and the witness
// all run for real. `GEO.usable` is flipped per test and restored in a `finally`.
const REAL_ROSTER_PROMPT = require('./functions/roster-prompt.js');
const GEO = { usable: false, real: false, /** @type {any} */ row: null };
const GEO_ROW = {
    memberName: 'L. Spexample',
    cells: ['', '05:30-11:30', 'RD', 'RD', '05:30-11:30', 'RD', 'RD'],
};
stub(require.resolve('./roster-prompt', { paths: [fnDir] }), {
    ...REAL_ROSTER_PROMPT,
    // `GEO.real` hands the call straight back to the REAL implementation, which is what the
    // full-path test below uses: with a genuinely openable PDF in the request, `extractRosterGeometry`,
    // `awaitGeometryWithin` and `buildCellTable` then ALL run for real, and the stub's shape stops
    // being something this file asserts about itself. See the "end to end" block at the bottom.
    buildCellTable: (geometry, memberNames) => (GEO.real
        ? REAL_ROSTER_PROMPT.buildCellTable(geometry, memberNames)
        : GEO.usable
            ? { usable: true, rows: [GEO.row || GEO_ROW], unmatched: [], reason: '' }
            : { usable: false, rows: [], unmatched: ['forced'], reason: 'forced off for the legacy-path cases' }),
});

// ── AN EARLY WAIT THAT GAVE UP (import-server-2) ────────────────────────────────────────────────
//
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
 * writes — so any collection it reached for would be a change worth failing on. (The retention purge
 * block at the end stands up a database of its own.)
 */
function makeDb() {
    return {
        collection(name) { assert.fail(`parseRosterPDF reached for Firestore (${name}) — it reads and writes none`); },
        runTransaction() { assert.fail('parseRosterPDF ran a Firestore transaction — it reads and writes none'); },
        batch() { assert.fail('parseRosterPDF batched a Firestore write — it reads and writes none'); },
    };
}

/** Every Auth call the handler makes, in order. */
function makeAuth({ token = { admin: true, name: 'G. Miller' } } = {}) {
    const ops = [];
    const auth = {
        verifyIdToken: async (bearer, checkRevoked) => {
            ops.push({ op: 'verifyIdToken', bearer, checkRevoked });
            if (!token) throw new Error('token verification failed');
            return token;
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
const rosterRequest = ({ auth = 'Bearer tok' } = {}) => withHelpers({
    method: 'POST',
    headers: {
        origin: 'https://myb-roster.web.app',
        ...(auth === null ? {} : { authorization: auth }),
        'x-week-ending': WEEK_ENDING,
        'x-roster-type': 'cea',
    },
    rawBody: Buffer.from(FAKE_PDF_BASE64, 'utf8'),
});

const modelCalls = () => AI.calls.filter((c) => c.kind === 'create');

const HOUR = 60 * 60 * 1000;

// ════════════════════════════════════════════════════════════════════════════════════════════════
// parseRosterPDF — the cost is somebody else's API key, and the model's reading of their document
// ════════════════════════════════════════════════════════════════════════════════════════════════

describe('parseRosterPDF: only an admin may spend the AI key', () => {
    // The guard is one line and had no test of any kind. What it holds back is not a write — this
    // endpoint writes nothing — but an unbounded spend on a secret key, and a general-purpose
    // document reader answering to anyone the project will issue a token to. Every refusal below
    // therefore asserts on the MODEL CALLS, not only on the status: returning 403 after asking
    // Claude would satisfy any status-code assertion ever written about this handler.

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
        assert.deepEqual(ops.filter((o) => o.op !== 'verifyIdToken'), [],
            'and nothing else happened either');
    });

    test('a manager claim is not enough — only admin', async () => {
        // `manager` writes overrides on members' behalf all day, so it is the tier most plausibly
        // mistaken for "senior enough". It has no business spending the AI key.
        build({ token: { manager: true, name: 'S. Stewart' } });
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
        build({ token: { name: 'L. Spexample' } });
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.deepEqual(Object.keys(out.body), ['error']);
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
    // Every other parse test hands the handler the fake above, which answers in the shape this code
    // expects and so cannot see the SDK change. These hand it the release functions/package.json
    // pins, aimed at a server on 127.0.0.1 that records what arrives and answers as the API would.
    // Nothing leaves the machine and no key is spent: that server is the API.
    //
    // What they catch that nothing else here can is an SDK release that sends another API version,
    // alters the request on its way out, or hands back a reply the handler then reads differently.
    // Dependabot proposes those releases, and this is what their CI runs.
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
            const out = await call(index.parseRosterPDF, rosterRequest());
            assert.equal(out.code, 502);
            assert.match(out.body.error, new RegExp(`refused the request \\(HTTP ${status}\\)`));
            assert.doesNotMatch(out.body.error, /try again in a moment/, 'a permanent refusal told the admin to retry');
            assert.doesNotMatch(out.body.error, /unreadable/, 'a refusal is not an unreadable answer');
            assert.equal(wire.requests.length, 1, `a ${status} was retried, and the same request is refused every time`);
        });
    }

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
    //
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
//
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
//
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
//
// A real Dispatch sheet prints an EMPTY placeholder row above the same member's real row. A model
// matching both to the one name returned the placeholder first, and the response carried six "no
// cell was read" questions for a member whose week was on the page. The name comes from the
// generated roster, so the case tracks the roster rather than going stale with one person.
describe('parseRosterPDF — an empty duplicate row never stands in front of the real one', () => {
    const DISPATCHER = require('./functions/roster-members.json').dispatcher[0];
    test('the member\'s real week arrives, once', async () => {
        const empty = { memberName: DISPATCHER, ...Object.fromEntries(DAY_HEADERS.map(h => [h, 'BLANK'])) };
        const real  = { memberName: DISPATCHER, Sun: 'BLANK', Mon: '06:00-14:00', Tue: '06:00-14:00', Wed: 'RD',
            Thu: 'RD', Fri: '14:00-22:00', Sat: '14:00-22:00' };
        const warn = console.warn; console.warn = () => {};
        let out;
        try {
            build({ aiReply: JSON.stringify({ columnHeaders: DAY_HEADERS, parsed: [empty, real] }) });
            const req = rosterRequest();
            req.headers['x-roster-type'] = 'dispatcher';
            out = await call(index.parseRosterPDF, req);
        } finally { console.warn = warn; }
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        const rows = out.body.parsed.filter((/** @type {any} */ e) => e.memberName === DISPATCHER);
        assert.equal(rows.length, 1, 'one member, one row');
        assert.deepEqual(out.body.dates.slice(1).map((/** @type {string} */ d) => rows[0].shifts[d]),
            ['06:00-14:00', '06:00-14:00', 'RD', 'RD', '14:00-22:00', '14:00-22:00']);
    });
});

// ── …AND THE REVIEW IS TOLD (import-dup, whole-app fix, Nov 2026) ───────────────────────────────
//
// Which row stands is settled above. The other row's only trace was a log line, so the admin had
// no reason to check that person against the PDF. `duplicateMembers` names each member the model
// listed more than once, judged against the same roster list as `missingMembers`.
describe('parseRosterPDF — a member the model listed twice is named in the response', () => {
    const DISPATCHER = require('./functions/roster-members.json').dispatcher[0];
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

    test('the empty placeholder row and the real one: the member is named, once', async () => {
        const empty = { memberName: DISPATCHER, ...Object.fromEntries(DAY_HEADERS.map(h => [h, 'BLANK'])) };
        const real  = { memberName: DISPATCHER, Sun: 'BLANK', Mon: '06:00-14:00', Tue: '06:00-14:00', Wed: 'RD',
            Thu: 'RD', Fri: '14:00-22:00', Sat: '14:00-22:00' };
        const out = await parse([empty, real, empty], 'dispatcher');
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
        assert.deepEqual(out.body.duplicateMembers, [DISPATCHER]);
        assert.ok(!out.body.missingMembers.includes(DISPATCHER), 'listed twice is not missing');
    });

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
//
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
            + 'Saturday 5 September 2026. Choose the week this roster is for and upload it again.');
        assert.equal(out.body.sheetWeekEnding, '2026-09-12');
        assert.equal(out.body.parsed, undefined, 'nothing reaches the review');
        assert.equal(modelCalls().length, 0, 'the model was asked to read a week the admin did not choose');
    });

    test('the heading for the week chosen lets the read go on as before', async () => {
        const { out } = await send(withHeading('05/09/2026'));
        assert.equal(out.code, 200, JSON.stringify(out.body).slice(0, 300));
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
            assert.equal(modelCalls().length, 1);
        } finally { SLOW.early = false; }
    });
});


// ── A MEETING, AND "NOT AVAILABLE", THROUGH THE WHOLE HANDLER (v25.38) ──────────────────────────
//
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

    test('on the geometry path, where the model is handed the printed cells', async () => {
        GEO.usable = true;
        GEO.row = { memberName: 'L. Spexample',
                    cells: ['NS', 'MTG', '10:00-14:00 | MTG', 'NA', 'NS', '09:00-11:00 | MTG RDW', 'N/A'] };
        const warn = console.warn; console.warn = () => {};
        try {
            build({ aiReply: JSON.stringify({ parsed: [{
                memberName: 'L. Spexample', Sunday: 'NS', Monday: 'MEET', Tuesday: 'MEET 10:00-14:00',
                Wednesday: 'NA', Thursday: 'NS', Friday: 'MEET RDW 09:00-11:00', Saturday: 'NA',
            }] }) });
            check(await call(index.parseRosterPDF, rosterRequest()));
        } finally {
            console.warn = warn;
            GEO.usable = false;
            GEO.row = null;
        }
    });
});


// ── THE GEOMETRY PATH, EXECUTED (v24.12) ───────────────────────────────────────────────────────
//
// The reply below is EXACTLY what `buildCellPrompt`'s own OUTPUT FORMAT block asks the model for:
// `parsed` alone, keyed by full day names, with no `columnHeaders`, `columnScan` or `sundayScan` —
// because on this path the grid already decided the day and there was no table to read headers off.
// Before v24.12 the coordinator required `columnHeaders` unconditionally and answered this with a
// 502, so phase 2 could not succeed on any real upload: the better the grid read, the more certain
// the failure.
describe('parseRosterPDF — the geometry path', () => {
    const GEOMETRY_REPLY = JSON.stringify({
        parsed: [{
            memberName: 'L. Spexample',
            Sunday: 'BLANK', Monday: '05:30-11:30', Tuesday: 'RD', Wednesday: 'RD',
            Thursday: '05:30-11:30', Friday: 'RD', Saturday: 'RD',
        }],
    });

    /** Run one request with the geometry path forced on, and always put it back. */
    const onGeometryPath = async (opts = {}) => {
        GEO.usable = true;
        try {
            build({ aiReply: GEOMETRY_REPLY, ...opts });
            return await call(index.parseRosterPDF, rosterRequest());
        } finally {
            GEO.usable = false;
        }
    };

    test('a reply carrying no columnHeaders is ACCEPTED — the grid supplied the days', async () => {
        const out = await onGeometryPath();
        assert.equal(out.code, 200,
            `the geometry path was rejected (${out.code}: ${JSON.stringify(out.body)}) — the `
            + 'coordinator is requiring something buildCellPrompt never asks the model for');
    });

    test('and the days land where the GRID put them, not where a header row would', async () => {
        const out = await onGeometryPath();
        const row = (out.body.parsed || []).find(e => e.memberName === 'L. Spexample');
        assert.ok(row, `no L. Spexample in the response: ${JSON.stringify(out.body).slice(0, 300)}`);
        // Sunday is the week's first date and was BLANK; Monday carries the duty. A one-day drift
        // — the defect the whole geometry programme exists to remove — moves the duty to Sunday.
        assert.equal(row.shifts['2026-08-30'], 'RD', 'Sunday BLANK should resolve to a rest day');
        assert.equal(row.shifts['2026-08-31'], '05:30-11:30', 'Monday should carry the duty');
    });

    test('the model is sent the CELLS and never the PDF — it must not re-read the table', async () => {
        await onGeometryPath();
        const blocks = modelCalls().at(-1).blocks;
        assert.ok(blocks.length > 0, 'the harness recorded no content blocks');
        assert.ok(blocks.some(b => b.type === 'text' && b.text.includes('ALREADY been separated into cells')),
            'the cell prompt was not the input — the geometry path sent something else');
        assert.ok(!blocks.some(b => b.type === 'document'),
            'the PDF was attached on the geometry path — the model can re-read the table and '
            + 'undo the grid\'s day assignment, which is the one thing this path exists to prevent');
    });

    test('a grid-placed read is not flagged as "couldn\'t be double-checked" (v24.23)', async () => {
        // The cell prompt asks for no column re-read, so the cross-check never runs on this path —
        // and 'unavailable' made the review tell the admin to double-check every day by hand on the
        // one path where the PDF's own grid placed each of them.
        const out = await onGeometryPath();
        assert.equal(out.body.crossCheck, 'not-applicable');
    });

    // Whole-app review, Oct 2026. The cell prompt asks for neither scan, and both repairs MOVE a cell
    // to another day. A model that volunteered them anyway had the right-shift repair realign a week
    // whose days the grid had already placed — the drift this path exists to remove. The reply is
    // the legacy-path DRIFTED shape (which the Sunday repair below DOES realign), so a geometry path
    // that still read the keys would move the Sunday duty onto Monday.
    test('a scan the model VOLUNTEERS is ignored — the grid placed the days, nothing re-places them', async () => {
        const out = await onGeometryPath({ aiReply: JSON.stringify({
            parsed: [{ memberName: 'L. Spexample', Sunday: '05:30-11:30', Monday: 'RD', Tuesday: 'RD',
                Wednesday: '05:30-11:30', Thursday: 'RD', Friday: 'RD', Saturday: 'BLANK' }],
            columnHeaders: DAY_HEADERS,
            columnScan: { Sun: { 'L. Spexample': 'BLANK' }, Mon: { 'L. Spexample': '05:30-11:30' },
                Tue: { 'L. Spexample': 'RD' }, Wed: { 'L. Spexample': 'RD' }, Thu: { 'L. Spexample': '05:30-11:30' },
                Fri: { 'L. Spexample': 'RD' }, Sat: { 'L. Spexample': 'RD' } },
            sundayScan: { 'L. Spexample': 'BLANK' },
        }) });
        assert.equal(out.code, 200);
        const s = out.body.parsed[0].shifts;
        assert.equal(s['2026-08-30'], '05:30-11:30', 'the grid put the duty on Sunday; a volunteered scan moved it');
        assert.equal(s['2026-08-31'], 'RD', 'Monday was a rest day in its own cell');
        assert.equal(s['2026-09-02'], '05:30-11:30', 'Wednesday keeps its own duty');
    });

    // Whole-app review, H3. On this path the server holds what every cell says, so a Sunday the
    // model reported BLANK over a cell holding a shift must not become the rest day a blank Sunday
    // otherwise is — that matched the base Sunday and the worked day vanished from the review.
    test('a worked Sunday read as BLANK reaches the review as a question, not as a rest day', async () => {
        GEO.row = { memberName: 'L. Spexample', cells: ['08:00-16:00 | CEA 3', ...GEO_ROW.cells.slice(1)] };
        try {
            const out = await onGeometryPath();
            assert.equal(out.code, 200);
            const sunday = out.body.parsed[0].shifts['2026-08-30'];
            assert.ok(String(sunday).startsWith('UNKNOWN|'), `the worked Sunday came back as ${sunday}`);
            assert.match(sunday, /08:00-16:00/, 'the review must say what the PDF cell holds');
            assert.equal(out.body.parsed[0].shifts['2026-08-31'], '05:30-11:30', 'Monday is untouched');
        } finally {
            GEO.row = null;
        }
    });

    // Test audit, 7 Nov 2026: the reverse of the case above, through the real handler, so the CALL
    // is guarded as well as the rule. The reply reads Tuesday as a rest day; the grid shows Tuesday
    // EMPTY. Monday to Saturday a blank is a question — the import must ask, not write the rest day.
    test('a rest day read for an EMPTY weekday cell reaches the review as a question, not as a rest day', async () => {
        GEO.row = { memberName: 'L. Spexample', cells: ['', '05:30-11:30', '', 'RD', '05:30-11:30', 'RD', 'RD'] };
        try {
            const out = await onGeometryPath();
            assert.equal(out.code, 200);
            const s = out.body.parsed[0].shifts;
            assert.match(String(s['2026-09-01']), /^UNKNOWN\|this Tuesday cell is empty on the PDF/,
                `the empty Tuesday came back as ${s['2026-09-01']}`);
            assert.equal(s['2026-09-02'], 'RD', 'Wednesday prints RD, and is a rest day');
            assert.equal(s['2026-08-30'], 'RD', 'a blank Sunday is still a rest day');
        } finally {
            GEO.row = null;
        }
    });

    test('the LEGACY path still requires columnHeaders — the guard was narrowed, not removed', async () => {
        build({ aiReply: JSON.stringify({ parsed: [PARSED_ROW] }) });   // GEO.usable stays false
        const out = await call(index.parseRosterPDF, rosterRequest());
        assert.equal(out.code, 502,
            'a legacy-path reply with no columnHeaders was accepted — there IS a header row on that '
            + 'path and nothing else decides the day');
    });
});

// ── END TO END: A REAL PDF, THE REAL EXTRACTOR, THE REAL HANDLER (v24.15) ───────────────────────
//
// Asked for by name in the v24.14 external review, and it closes a seam the block above cannot.
//
// Everything so far proves ONE HALF each. `roster-geometry.test.mjs` drives a hand-built PDF
// through the real `pdfjs` and proves the ADAPTER reads a drawn grid. The geometry-path tests above
// stub `buildCellTable` and prove the COORDINATOR behaves once a grid is usable. Neither asks
// whether the two AGREE — and a stub returning a shape the real extractor never produces leaves
// both green with the wiring broken.
//
// That is not hypothetical. It is exactly what v24.12 had to fix: phase 2 geometry was present and
// the coordinator rejected every document it placed, because it still demanded `columnHeaders` the
// cell prompt does not ask the model for. Roughly 3,000 tests passed throughout.
//
// So here nothing between the HTTP boundary and the model is stubbed: `extractRosterGeometry` opens
// a real PDF with real pdfjs, `awaitGeometryWithin` races it, and the REAL `buildCellTable` matches
// real roster names against the rows it found. Only the model is faked, because it must be.
//
// THE PDF CARRIES THE WHOLE CEA ROSTER, and it has to. `buildCellTable` is all-or-nothing per
// document — a single unplaced member makes it `usable: false` — so a two-row fixture would take
// the legacy path and quietly test nothing. The names are read from `roster-members.json` at run
// time rather than typed here, so the fixture tracks the roster instead of rotting against it.
describe('end to end: a real PDF through the real extractor and the real handler', () => {
    const CEA = require('./functions/roster-members.json').cea;

    /** Every CEA on one page. Sunday is left PHYSICALLY EMPTY for the first member. */
    const rowsFor = (names) => [
        ['Sunday', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        ...names.map((n, i) => i === 0
            ? [n, '', 'RD', '06:20-14:20', '06:20-14:20', 'RD', '07:00-16:00', '07:00-15:00']
            : [n, '08:00-16:00', 'RD', 'RD', '08:00-16:00', '08:00-16:00', '08:00-16:00', '08:00-16:00']),
    ];

    // 26 bands have to fit between the vertical rules (y 100..800), so the rows are shorter than
    // the 50pt the two-row fixtures use. The extractor reads bands, not a fixed height.
    const realPdf = () => buildPdf([rosterPage(rowsFor(CEA), { top: 800, rowH: 25 })]);

    /** A model reply that echoes the cells back, keyed by the full day names the cell table stamps. */
    const replyFor = (names) => JSON.stringify({
        parsed: names.map((n, i) => (i === 0
            ? { memberName: n, Sunday: 'BLANK', Monday: 'RD', Tuesday: '06:20-14:20', Wednesday: '06:20-14:20', Thursday: 'RD', Friday: '07:00-16:00', Saturday: '07:00-15:00' }
            : { memberName: n, Sunday: '08:00-16:00', Monday: 'RD', Tuesday: 'RD', Wednesday: '08:00-16:00', Thursday: '08:00-16:00', Friday: '08:00-16:00', Saturday: '08:00-16:00' })),
    });

    /** One request with the REAL extractor in the loop, always put back. */
    const throughRealGeometry = async () => {
        GEO.real = true;
        try {
            build({ aiReply: replyFor(CEA) });
            const req = rosterRequest();
            req.rawBody = Buffer.from(realPdf().toString('base64'), 'utf8');
            return await call(index.parseRosterPDF, req);
        } finally {
            GEO.real = false;
        }
    };

    test('the real grid places every roster row, and the handler accepts it', async () => {
        const out = await throughRealGeometry();
        assert.equal(out.code, 200,
            `the real geometry path was rejected (${out.code}: ${JSON.stringify(out.body).slice(0, 400)}). `
            + 'Either the extractor is no longer placing every row, or the coordinator is demanding '
            + 'something buildCellPrompt does not ask the model for — the v24.12 defect.');
    });

    test('and the model was sent CELLS, which is the proof the real path was taken', async () => {
        await throughRealGeometry();
        const blocks = modelCalls().at(-1).blocks;
        assert.ok(blocks.some(b => b.type === 'text' && b.text.includes('ALREADY been separated into cells')),
            'the cell prompt was not used — the real extractor fell back to the legacy path, so this '
            + 'whole block silently stopped testing what it claims to');
        assert.ok(!blocks.some(b => b.type === 'document'),
            'the PDF was attached as well: on the geometry path the model must not re-read the table');
    });

    test('a physically EMPTY Sunday resolves to a rest day, and Monday keeps its own cell', async () => {
        const out = await throughRealGeometry();
        const row = (out.body.parsed || []).find(e => e.memberName === CEA[0]);
        assert.ok(row, `no ${CEA[0]} in the response: ${JSON.stringify(out.body).slice(0, 300)}`);
        // The one-day drift this programme exists to remove would move the duty onto Sunday.
        assert.equal(row.shifts[DATES[0]], 'RD', 'the blank Sunday should resolve to a rest day');
        assert.equal(row.shifts[DATES[1]], 'RD', 'Monday should keep its own cell');
        assert.equal(row.shifts[DATES[2]], '06:20-14:20', 'Tuesday should carry the duty');
    });
});

// ── The Sunday repair, through the handler (v24.28 review) ─────────────────────────────────────
//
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
//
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

// ── THE RETENTION PURGE, AS index.js WIRES IT (test audit, 7 Nov 2026) ─────────────────────────────
//
// Since Overtime was archived (4 Dec 2026) the purge is the ONE Overtime function still deployed, and it is the
// only irreversible thing the feature does. Whether a run DELETES is decided by a single line in the
// composition root — `purgeArmed: purgeArmedAt` — and nothing ran that line: `true` (deleting from
// the first expiry on 21 Nov, before a single dry run had named a real week), `false` (staff
// availability kept past its 91-day retention for ever) and `purgeArmedAt()` (the date read ONCE, at
// load, so a warm instance that booted before 1 Dec goes on dry-running after it) all left every
// Functions suite green. This block drives the flag production passes, through the export Cloud Scheduler
// calls, from one instance that stays warm across the arming date — and, since the suites that drove the
// handler went with the archive, what an ARMED run selects, the order it deletes in, its bound and its
// failure, each of which leaves the 30 Nov / 1 Dec test green when broken.
describe('the retention purge as index.js wires it: armed on 1 December, decided per run', () => {
    // The first week the scheduler made, ending Sat 22 Aug 2026: expired from 21 Nov, so the 30 Nov
    // run has a real window to report and the 1 Dec run a real window to delete.
    const WEEK = '2026-08-22';
    const RETENTION = Date.UTC(2026, 10, 21);   // 91 days after its Saturday, 00:00 London (GMT)
    // The scheduled 04:00 London runs either side of the owner's date (GMT in winter, so 04:00 UTC).
    const LAST_DRY_RUN = Date.UTC(2026, 10, 30, 4, 0);
    const FIRST_ARMED  = Date.UTC(2026, 11, 1, 4, 0);

    /** An expired window with a tree beneath it, as the purge walks it. */
    const tree = () => ({
        [`overtimeWindows/${WEEK}`]: { weekEnding: WEEK, retentionUntil: { toMillis: () => RETENTION } },
        [`overtimeWindows/${WEEK}/participants/A. Member`]: { memberName: 'A. Member' },
        [`overtimeWindows/${WEEK}/submissions/A. Member`]: { currentRevision: 1 },
        [`overtimeWindows/${WEEK}/submissions/A. Member/revisions/0001`]: { revision: 1 },
    });

    /** Just enough Firestore for the purge: listings by path, `.select()`, and batched deletes. */
    function makeWindowsDb(seed) {
        const store = new Map(Object.entries(seed));
        const kids = (path) => [...store.keys()]
            .filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/')).sort();
        const docRef = (path) => ({ path, id: path.split('/').pop(), collection: (n) => collRef(`${path}/${n}`) });
        const collRef = (path) => {
            const get = async () => {
                const docs = kids(path).map((k) => ({ id: k.split('/').pop(), ref: docRef(k), data: () => store.get(k) }));
                return { docs, size: docs.length };
            };
            return { path, get, select: () => ({ get }) };
        };
        return {
            store,
            collection: (name) => {
                assert.equal(name, 'overtimeWindows', 'the purge touches exactly one top-level collection');
                return collRef(name);
            },
            batch: () => {
                const doomed = [];
                return {
                    delete: (ref) => { doomed.push(ref.path); },
                    commit: async () => { for (const p of doomed) store.delete(p); },
                };
            },
        };
    }

    /**
     * index.js required FRESH with the clock at `ms` — a Cloud Function instance that cold-started
     * then. The cached copy the rest of this file uses is put back afterwards.
     * @param {number} ms
     */
    function bootIndexAt(ms) {
        const indexPath = require.resolve('./functions/index.js');
        const held = require.cache[indexPath];
        const realNow = Date.now;
        Date.now = () => ms;
        delete require.cache[indexPath];
        try { return require(indexPath); }
        finally { Date.now = realNow; require.cache[indexPath] = held; }
    }

    test('guard the guard — the instants below are the runs Cloud Scheduler really makes', () => {
        const trigger = index.purgeExpiredOvertimeWindows.__endpoint.scheduleTrigger;
        assert.deepEqual({ schedule: trigger.schedule, timeZone: trigger.timeZone },
            { schedule: '0 4 * * *', timeZone: 'Europe/London' });
        assert.ok(RETENTION < LAST_DRY_RUN, 'the fixture week must already be past its retention on 30 Nov');
    });

    test('one warm instance: the 30 Nov run only reports, the 1 Dec run deletes', async () => {
        const db = makeWindowsDb(tree());
        W = { auth: null, db };
        // Booted the evening before the last dry run and never cold-started again — the instance a
        // date read at load would leave disarmed on the 1st.
        const warm = bootIndexAt(LAST_DRY_RUN - 8 * HOUR);
        const realNow = Date.now;
        const realLog = console.log;
        const logs = [];
        console.log = (...a) => { logs.push(a.join(' ')); };
        try {
            Date.now = () => LAST_DRY_RUN;
            await warm.purgeExpiredOvertimeWindows.run({});
            assert.equal(db.store.size, 4,
                'the 30 Nov run deleted — the purge armed before the owner\'s 1 December');
            assert.ok(logs.some((l) => l.includes(`${WEEK}:`) && l.includes('would delete (dry run)')),
                `the dry run did not name the week it would remove: ${logs.join(' | ')}`);

            Date.now = () => FIRST_ARMED;
            await warm.purgeExpiredOvertimeWindows.run({});
            assert.equal(db.store.size, 0,
                'the 1 Dec run deleted nothing — the arming date is not 1 December, or it was read '
                + 'once when the instance booted rather than on every run');
            assert.ok(logs.some((l) => l.includes(`${WEEK}:`) && l.includes('DELETED')),
                `the armed run did not report what it removed: ${logs.join(' | ')}`);
        } finally {
            Date.now = realNow;
            console.log = realLog;
        }
    });
    // ── WHAT AN ARMED RUN DOES (moved here when Overtime was archived, 4 Dec 2026) ──────────────────
    /** One window, with `retention` as its retentionUntil (undefined: the field absent), and a small tree. */
    const windowAt = (/** @type {string} */ week, /** @type {any} */ retention) => ({
        [`overtimeWindows/${week}`]: retention === undefined ? { weekEnding: week }
            : { weekEnding: week, retentionUntil: { toMillis: () => retention } },
        [`overtimeWindows/${week}/participants/A. Member`]: { memberName: 'A. Member' },
        [`overtimeWindows/${week}/submissions/A. Member`]: { currentRevision: 1 },
        [`overtimeWindows/${week}/submissions/A. Member/revisions/0001`]: { revision: 1 },
    });

    /** One armed run of the real export against `db`, with console.log captured. @returns {Promise<string[]>} */
    async function armedRun(/** @type {any} */ db) {
        W = { auth: null, db };
        const warm = bootIndexAt(FIRST_ARMED);
        const realNow = Date.now;
        const realLog = console.log;
        const realErr = console.error;
        const logs = [];
        console.log = (...a) => { logs.push(a.join(' ')); };
        console.error = (...a) => { logs.push(a.map(String).join(' ')); };
        try {
            Date.now = () => FIRST_ARMED;
            await warm.purgeExpiredOvertimeWindows.run({});
        } finally {
            Date.now = realNow;
            console.log = realLog;
            console.error = realErr;
        }
        return logs;
    }

    test('armed, a window still inside its retention — or with none recorded — is never selected', async () => {
        const LIVE = '2026-11-28';
        const db = makeWindowsDb({ ...tree(), ...windowAt(LIVE, FIRST_ARMED + 30 * 86_400_000), ...windowAt('2026-12-05', undefined) });
        await armedRun(db);
        const left = [...db.store.keys()];
        assert.equal(left.filter((k) => k.startsWith(`overtimeWindows/${WEEK}`)).length, 0, 'the expired week survived');
        assert.equal(left.filter((k) => k.startsWith(`overtimeWindows/${LIVE}`)).length, 4,
            'a week inside its retention was purged — members\' answers deleted before the date they were promised');
        assert.equal(left.filter((k) => k.startsWith('overtimeWindows/2026-12-05')).length, 4,
            'a week with no retention date was purged — a missing field must never read as expired');
    });

    test('armed, the window is deleted LAST and a revision before its submission head, so an interrupted run orphans nothing', async () => {
        const db = makeWindowsDb(tree());
        /** @type {string[]} */
        const order = [];
        const realBatch = db.batch;
        db.batch = () => {
            const b = realBatch();
            const realDelete = b.delete;
            b.delete = (/** @type {any} */ ref) => { order.push(ref.path); return realDelete(ref); };
            return b;
        };
        await armedRun(db);
        assert.equal(order.length, 4, `expected the whole tree deleted, got ${order.join(', ')}`);
        assert.equal(order.at(-1), `overtimeWindows/${WEEK}`, 'the window parent must go last');
        assert.ok(order.indexOf(`overtimeWindows/${WEEK}/submissions/A. Member/revisions/0001`)
            < order.indexOf(`overtimeWindows/${WEEK}/submissions/A. Member`), 'a revision must go before its submission head');
    });

    test('armed, one run clears at most five weeks and says how many it left for the next', async () => {
        const seed = {};
        for (let i = 0; i < 6; i++) Object.assign(seed, windowAt(`2026-07-${String(4 + i).padStart(2, '0')}`, RETENTION));
        const db = makeWindowsDb(seed);
        const logs = await armedRun(db);
        const windowsLeft = [...db.store.keys()].filter((k) => k.split('/').length === 2);
        assert.deepEqual(windowsLeft, ['overtimeWindows/2026-07-09'], 'the five OLDEST go first, and only five');
        assert.ok(logs.some((l) => /1 more expired window left for the next run/.test(l)),
            `the arrears were not reported: ${logs.join(' | ')}`);
    });

    test('a failed listing stands the run down: nothing deleted, and nothing thrown out of the scheduled run', async () => {
        const db = makeWindowsDb(tree());
        db.collection = () => ({ get: async () => { throw new Error('unavailable'); } });
        const logs = await armedRun(db);
        assert.equal(db.store.size, 4, 'nothing should have been deleted');
        assert.ok(logs.some((l) => l.includes('could not list windows — standing down')), `no stand-down logged: ${logs.join(' | ')}`);
    });

    test('purgeArmedAt: armed from 00:00 UTC on 1 December 2026, and closed on a clock it cannot read', () => {
        const { purgeArmedAt, PURGE_ARMS_AT } = require('./functions/overtime-purge.js');
        assert.equal(PURGE_ARMS_AT, Date.UTC(2026, 11, 1));
        assert.equal(purgeArmedAt(Date.UTC(2026, 10, 30, 23, 59)), false);
        assert.equal(purgeArmedAt(Date.UTC(2026, 11, 1)), true);
        assert.equal(purgeArmedAt(Date.UTC(2027, 2, 15)), true);
        assert.equal(purgeArmedAt(NaN), false, 'an unreadable clock must fail closed');
        assert.equal(purgeArmedAt(Number.NEGATIVE_INFINITY), false);
        assert.equal(purgeArmedAt(Number.POSITIVE_INFINITY), false, 'an infinite clock is not a date past the arming');
    });
});

describe('parseRosterPDF refuses a request it cannot place on the right days, before the model is asked (whole-app check)', () => {
    // Each refusal had no test: deleting any one of these checks left every suite green. The week-ending check is one of the
    // defences against a week written onto the wrong days (.claude/rules/roster-import.md). Each request below differs from
    // the accepted one (`rosterRequest`, the positive control above) in ONE thing.
    const variant = (/** @type {Record<string, string>} */ headers, body = FAKE_PDF_BASE64) => withHelpers({
        method: 'POST',
        headers: { origin: 'https://myb-roster.web.app', authorization: 'Bearer tok', 'x-week-ending': WEEK_ENDING, 'x-roster-type': 'cea', ...headers },
        rawBody: Buffer.from(body, 'utf8'),
    });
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

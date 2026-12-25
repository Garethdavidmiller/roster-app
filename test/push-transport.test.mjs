// @lane functions
/**
 * push-transport.test.mjs — the two SENDERS, driven for real (v21.85).
 *
 * Run: node scripts/run-tests.mjs test/push-transport.test.mjs   (part of `npm run test:functions`)
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────────────────────────
 *
 * `functions/push.js` is the one place a notification actually leaves the building, and it had no
 * tests at all. Everything around it was covered — the payload builder's wording, the deploy
 * surface, who the reset notice is addressed to — while the code that decides whether an addressed
 * notice reaches one person or fifty was held together by a careful module header.
 *
 * That mattered more from v21.85, when `sendTargetedPush`'s RETURN VALUE became load-bearing: the
 * reset endpoint now writes "the admin was notified" into Firestore based on it, and coalesces the
 * next locked-out member's notification behind that record. If this function goes back to counting
 * ATTEMPTS rather than acceptances, the endpoint records a delivery that never happened and
 * silences a real request — with every test in `auth-endpoints.test.mjs` still green, because they
 * fake this module. This file is the other half of that seam.
 *
 * Organised by the two ways a send is wrong, which are not symmetrical:
 *   · **Too WIDE** is a leak. "N. Surname is locked out" reaching fifty colleagues cannot be undone,
 *     so every fail-closed branch is asserted by name.
 *   · **Miscounted** is a lie the caller then acts on. Cheap to fix, invisible from here, and the
 *     consequence lands somewhere else entirely.
 *
 * ── WHAT THE MUTATION SWEEP FOUND, AND WHY IT SURVIVED (F7, Sep 2026) ───────────────────────────
 *
 * The cleanup rule was tested on ONE sender. Inverting `shouldDeleteSubscription(...)` to `true`
 * inside `sendTargetedPush` failed a test; the identical mutation inside `fanOutPush` did not —
 * and `fanOutPush` is the one that touches every device in the project. The test that was supposed
 * to cover it was called "fanOutPush applies the same rule" and fed it a 410: it asserted the
 * DELETE half and never the KEEP half, so the only code path it could see was the one where
 * deleting is correct.
 *
 * The cost of that gap is the v16.15 regression restored on the broadcast path. A bad VAPID key
 * does not fail one device, it returns 401 for EVERY device — so a single Huddle fan-out would
 * empty `pushSubscriptions` for the whole roster. Nothing errors, nothing is recoverable, and
 * every member has to find the bell and turn it back on. The status table is therefore a LOOP over
 * both senders, and its failure message names which sender and which status code disagreed.
 *
 * The same sweep found `sendTargetedPush`'s uid hygiene untested in both halves. The `new Set(...)`
 * is not tidiness: a uid listed twice sends the member two identical notifications and returns 2,
 * and that number is what `requestPasswordReset` writes down as "the admin was reached". The
 * `typeof u === 'string' && u` filter is what keeps a junk entry from becoming a Firestore query
 * the admin SDK refuses outright — which would reject the whole `Promise.all` and lose a
 * legitimately-addressed notification along with it. Both are asserted on the QUERIES ISSUED,
 * because that is where each one is visible.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);
const fnDir = new URL('./functions/', REPO_ROOT_URL).pathname;
const firePath    = require.resolve('firebase-admin/firestore', { paths: [fnDir] });
const webpushPath = require.resolve('web-push', { paths: [fnDir] });
const pushPath    = require.resolve('./functions/push.js');

/**
 * Build push.js against a fake Firestore and a fake web-push.
 *
 * `queries` records every equality filter the module actually issued, in order. That is the only
 * place the uid hygiene in `sendTargetedPush` is visible: a duplicate uid and a junk one both
 * produce a perfectly ordinary-looking result set, and what they cost is an extra round trip the
 * real SDK may refuse (`undefined` is not a valid query constraint) and an extra send counted as
 * an extra acceptance.
 *
 * @param {Array<{id: string, owner?: string, endpoint: string}>} subs   what pushSubscriptions holds
 * @param {(endpoint: string) => number|undefined} statusFor  HTTP status to fail an endpoint with
 * @param {(value: any) => boolean} lookupFails  an owner query that REJECTS (a transient Firestore error)
 * @param {boolean} deleteFails  a dead record's delete REJECTS
 */
function build(subs, statusFor = () => undefined, lookupFails = () => false, deleteFails = false) {
    const sent = [];
    const deleted = [];
    const queries = [];
    const docFor = (s) => ({
        id: s.id,
        data: () => ({ endpoint: s.endpoint, keys: { p256dh: 'p', auth: 'a' }, owner: s.owner }),
        ref: { delete: async () => { if (deleteFails) throw new Error('no deletes today'); deleted.push(s.id); } },
    });
    const collection = (name) => {
        // THE COLLECTION IS PART OF THE QUERY TOO: a fake that answered for any name let a misspelt one pass
        // every test here, and in production it reads nothing and reaches nobody.
        if (name !== 'pushSubscriptions') throw new Error(`fake collection(): only pushSubscriptions exists, got ${JSON.stringify(name)}`);
        return {
        get: async () => ({ docs: subs.map(docFor), size: subs.length, empty: subs.length === 0 }),
        where: (field, op, value) => {
            // THE OPERATOR IS PART OF THE QUERY (test audit, 7 Nov 2026). This fake took `_op` and
            // filtered by equality whatever it said, so `'!='` — every OTHER member's devices —
            // passed every test, in sendTargetedPush (a locked-out member's name, sent to everyone
            // else) and in the leaver sweep (everyone else's records deleted, the leaver's kept).
            // It models '==' and refuses anything else, so a changed operator fails here.
            if (op !== '==') throw new Error(`fake where(): only '==' is modelled, got ${JSON.stringify(op)} on ${field}`);
            queries.push(value);
            return {
                get: async () => {
                    if (lookupFails(value)) throw Object.assign(new Error('unavailable'), { code: 14 });
                    const hit = subs.filter((s) => s[field] === value);
                    return { docs: hit.map(docFor), size: hit.length, empty: hit.length === 0 };
                },
            };
        },
        };
    };
    require.cache[firePath] = { id: firePath, filename: firePath, loaded: true,
        exports: { getFirestore: () => ({ collection }) } };
    require.cache[webpushPath] = { id: webpushPath, filename: webpushPath, loaded: true, exports: {
        setVapidDetails: () => {},
        sendNotification: async (sub, payload, options) => {
            const code = statusFor(sub.endpoint);
            if (code) { const e = new Error(`HTTP ${code}`); e.statusCode = code; throw e; }
            // The KEYS are recorded with the endpoint (test audit, 22 Dec 2026): a push service cannot be sent to
            // without them, and a fake that kept only the endpoint could not see them dropped.
            sent.push({ endpoint: sub.endpoint, keys: sub.keys, payload, options });
        },
    } };
    delete require.cache[pushPath];
    const mod = require('./functions/push.js');
    mod.setupWebPush({ value: () => 'private' }, 'public');
    return { mod, sent, deleted, queries };
}

const sub = (id, owner, endpoint = `https://fcm.googleapis.com/fcm/send/${id}`) => ({ id, owner, endpoint });
const PAYLOAD = { title: 'x', body: 'y', tag: 'reset-request', url: 'https://myb-roster.web.app/' };

beforeEach(() => { for (const p of [firePath, webpushPath, pushPath]) delete require.cache[p]; });

describe('sendTargetedPush fails CLOSED — an addressed notice never widens', () => {
    test('no target uids sends nothing', async () => {
        // There is deliberately no "no targets → fall back to everyone" branch. This asserts the
        // absence of the single most dangerous line that could be added to this file.
        const { mod, sent } = build([sub('a', 'uid_admin'), sub('b', 'uid_other')]);
        assert.equal(await mod.sendTargetedPush(PAYLOAD, [], '[t]'), 0);
        assert.deepEqual(sent, []);
    });

    // @guards targeted-push-owner-filter
    test('a subscription with no owner stamp is skipped, never assumed', async () => {
        // Legacy docs written before v17.76 carry no `owner`. Guessing that an unowned device
        // belongs to the target is how a private notice reaches a shared office PC.
        const { mod, sent } = build([sub('legacy', undefined)]);
        assert.equal(await mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]'), 0);
        assert.deepEqual(sent, []);
    });

    test('only the named uid s own devices are sent to', async () => {
        const { mod, sent } = build([
            sub('admin1', 'uid_admin'), sub('admin2', 'uid_admin'), sub('someone', 'uid_other'),
        ]);
        assert.equal(await mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]'), 2);
        assert.deepEqual(sent.map((s) => s.endpoint).sort(),
            ['https://fcm.googleapis.com/fcm/send/admin1', 'https://fcm.googleapis.com/fcm/send/admin2']);
        // WHAT was sent, not only to whom: the whole payload the caller built, with each record's own keys.
        for (const s of sent) {
            assert.deepEqual(JSON.parse(s.payload), PAYLOAD, 'the notice that left is not the notice that was built');
            assert.deepEqual(s.keys, { p256dh: 'p', auth: 'a' });
        }
    });
});

describe('one failed owner lookup costs that owner only — never the whole send', () => {
    // The pay reminder addresses every CEA and CES member (~34 lookups).
    // With the lookups gathered by Promise.all, one transient Firestore error rejected the whole call:
    // nobody was reached, though the comment above the query promised the opposite.
    test('the other targets are still sent, and only their acceptances are counted', async () => {
        const { mod, sent } = build(
            [sub('a', 'uid_a'), sub('b', 'uid_b'), sub('c', 'uid_c')], undefined, (uid) => uid === 'uid_b');
        const accepted = await mod.sendTargetedPush(PAYLOAD, ['uid_a', 'uid_b', 'uid_c'], '[t]');
        assert.equal(accepted, 2, 'one failed lookup lost the other targets');
        assert.deepEqual(sent.map((s) => s.endpoint).sort(),
            ['https://fcm.googleapis.com/fcm/send/a', 'https://fcm.googleapis.com/fcm/send/c']);
    });

    test('every lookup failing sends nothing and answers zero — and never widens to everyone', async () => {
        const { mod, sent } = build(
            [sub('a', 'uid_a'), sub('b', 'uid_b'), sub('legacy', undefined)], undefined, () => true);
        const errors = [];
        const realError = console.error;
        console.error = (...a) => { errors.push(a.map(String).join(' ')); };
        let accepted;
        try {
            accepted = await mod.sendTargetedPush(PAYLOAD, ['uid_a', 'uid_b'], '[t]');
        } finally {
            console.error = realError;
        }
        assert.equal(accepted, 0, 'zero is the answer a caller may rely on: nobody was reached');
        assert.deepEqual(sent, []);
        // Logged as an ERROR: a scheduled notice that reached nobody leaves no other trace.
        assert.ok(errors.some(l => l.includes('Every subscription lookup failed')), errors.join('\n'));
    });
});

describe('the returned count means ACCEPTED, because a caller writes it down', () => {
    test('a send that failed is not counted', async () => {
        // The number the reset endpoint stamps `notifiedAt` from. Counting the attempt here would
        // record a notification nobody received and coalesce the next member behind it.
        const { mod } = build(
            [sub('good', 'uid_admin'), sub('bad', 'uid_admin')],
            (ep) => (ep.endsWith('/bad') ? 500 : undefined),
        );
        assert.equal(await mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]'), 1);
    });

    test('every send failing returns zero, not the number tried', async () => {
        const { mod } = build([sub('a', 'uid_admin'), sub('b', 'uid_admin')], () => 500);
        assert.equal(await mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]'), 0,
            'zero is the direction a caller is entitled to rely on');
    });
});

// BOTH senders, every status code. The cleanup rule is written out twice in `push.js` — once per
// sender — and until this loop existed only one copy was tested. Deleting is correct for exactly two
// statuses and catastrophic for the rest, so each sender is driven through all four rather than
// through the one status that happens to prove the branch the test author had in mind.
const SENDERS = [
    { name: 'sendTargetedPush', run: (mod) => mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]') },
    { name: 'fanOutPush',       run: (mod) => mod.fanOutPush(PAYLOAD, '[f]') },
];

describe('dead-subscription cleanup keeps its 410-vs-401 distinction — in BOTH senders', () => {
    // A 401 is a VAPID misconfiguration, not a dead endpoint. Deleting on 401 would empty the whole
    // collection on any key error — silently, and permanently for every member.
    for (const { name, run } of SENDERS) {
        for (const [code, shouldDelete] of [[410, true], [404, true], [401, false], [500, false]]) {
            test(`${name}: HTTP ${code} ${shouldDelete ? 'deletes' : 'keeps'} the subscription`, async () => {
                const { mod, deleted } = build([sub('x', 'uid_admin')], () => code);
                await run(mod);
                assert.deepEqual(deleted, shouldDelete ? ['x'] : [],
                    `${name} got the wrong answer for HTTP ${code}`);
            });
        }
    }

    test('a dead record that will not delete is logged, never swallowed, and costs nobody their notice', async (t) => {
        const said = [];
        t.mock.method(console, 'warn', (...a) => { said.push(a.map(String).join(' ')); });
        const { mod, sent } = build([sub('gone', 'uid_a'), sub('fine', 'uid_b')], (ep) => (ep.endsWith('/gone') ? 410 : undefined), undefined, true);
        assert.equal(await mod.fanOutPush(PAYLOAD, '[f]'), 1);
        assert.equal(sent.length, 1);
        assert.deepEqual(said, ['[f] Could not remove dead subscription gone: no deletes today']);
    });

    test('a VAPID key error — 401 on EVERY device — deletes nothing on a fan-out', async () => {
        // The v16.15 regression, written as the shape it actually arrives in. A rotated or mistyped
        // key does not fail one endpoint; it fails all of them at once, so the sender that reaches
        // every device is the one where "delete on any error" empties the collection. One Huddle,
        // and every member has to find the bell again.
        const { mod, deleted, sent } = build(
            [sub('a', 'uid_a'), sub('b', 'uid_b'), sub('c', undefined)], () => 401);
        await mod.fanOutPush(PAYLOAD, '[f]');
        assert.deepEqual(deleted, [], 'a key error must never be read as three dead endpoints');
        assert.deepEqual(sent, [], 'and nothing was delivered — which is the visible half');
    });

    test('a fan-out separates the dead device from the misconfigured one in the same pass', async () => {
        // The mixed case, which is the only one where the two halves of the rule are exercised
        // against each other: one genuinely-gone endpoint, one auth failure, one healthy phone.
        const { mod, deleted, sent } = build(
            [sub('gone', 'uid_a'), sub('badkey', 'uid_b'), sub('fine', 'uid_c')],
            (ep) => (ep.endsWith('/gone') ? 410 : ep.endsWith('/badkey') ? 401 : undefined),
        );
        const accepted = await mod.fanOutPush(PAYLOAD, '[f]');
        assert.deepEqual(deleted, ['gone'], 'only the 410 is removed');
        assert.equal(sent.length, 1, 'and the healthy device still got it');
        // The senders log this number, so a broadcast that reached one phone of three must not read as three.
        assert.equal(accepted, 1, 'a fan-out answers how many ACCEPTED it, as the targeted sender does');
    });
});

describe('sendTargetedPush cleans its uid list before it queries — both halves', () => {
    // Asserted on the QUERIES ISSUED, because that is where each half is visible: the result sets
    // look ordinary either way, and the cost lands elsewhere.

    test('a uid listed twice is queried once, sent once, and counted once', async () => {
        // Without the `new Set(...)` the member's phone buzzes twice for one event and `accepted`
        // comes back 2 — the number `requestPasswordReset` stamps as "the admin was reached", and
        // the number that then coalesces the next locked-out colleague into silence.
        const { mod, sent, queries } = build([sub('phone', 'uid_admin')]);
        const accepted = await mod.sendTargetedPush(PAYLOAD, ['uid_admin', 'uid_admin'], '[t]');
        assert.deepEqual(queries, ['uid_admin'], 'one query per distinct uid');
        assert.equal(sent.length, 1, 'one notification, not two');
        assert.equal(accepted, 1, 'and one acceptance — the caller writes this number down');
    });

    test('a junk entry never becomes a query', async () => {
        // `undefined` is not a valid Firestore query constraint — the admin SDK throws on it, which
        // would reject the whole `Promise.all` and lose the real recipient beside it. An empty
        // string and a null are merely wasted round trips. None of them may reach the collection.
        const { mod, sent, queries } = build([sub('phone', 'uid_admin')]);
        const accepted = await mod.sendTargetedPush(
            PAYLOAD, ['uid_admin', '', null, undefined, 0, 42, {}], '[t]');
        assert.deepEqual(queries, ['uid_admin'], 'only the real uid was asked about');
        assert.equal(sent.length, 1, 'and the real recipient still got it');
        assert.equal(accepted, 1);
    });

    test('a list of nothing BUT junk sends nothing and queries nothing', async () => {
        // The fail-closed direction again, reached from the other end: a caller handing over a list
        // of unresolved lookups must produce silence, not a query storm and certainly not a fan-out.
        const { mod, sent, queries } = build([sub('legacy', undefined), sub('phone', 'uid_admin')]);
        assert.equal(await mod.sendTargetedPush(PAYLOAD, [null, undefined, ''], '[t]'), 0);
        assert.deepEqual(queries, []);
        assert.deepEqual(sent, []);
    });
});

test('fanOutPush reaches EVERY subscription, owner stamp or not', async () => {
    // The contrast that gives the targeted sender its meaning. A document arrival is for everybody,
    // including the legacy devices `sendTargetedPush` deliberately refuses to guess about.
    const { mod, sent } = build([sub('a', 'uid_a'), sub('b', undefined), sub('c', 'uid_c')]);
    assert.equal(await mod.fanOutPush(PAYLOAD, '[f]'), 3);
    assert.equal(sent.length, 3);
    for (const s of sent) {
        assert.deepEqual(JSON.parse(s.payload), PAYLOAD);
        assert.deepEqual(s.keys, { p256dh: 'p', auth: 'a' });
    }
});

// ── ONLY TO A PUSH SERVICE (v24.48, external audit F4) ──────────────────────────────────────────────
// A stored endpoint is whatever a browser — or anybody signed in — wrote. Sending to it unchecked made
// the Function POST to a destination of somebody else's choosing. Both senders refuse, and neither
// DELETES the record: an unrecognised host might be a real provider this list has not met.
// @guards push-endpoint-guard
test('both senders skip an endpoint that is not a push service, and keep the record', async () => {
    const hostile = [sub('a', 'uid_admin'), sub('x', 'uid_admin', 'https://127.0.0.1:8443/audit-only'),
        sub('y', 'uid_admin', 'https://fcm.googleapis.com.evil.example/z')];
    const t = build(hostile);
    const n = await t.mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]');
    assert.equal(n, 1, 'only the real one counts as accepted');
    assert.deepEqual(t.sent.map(s => s.endpoint), ['https://fcm.googleapis.com/fcm/send/a']);
    assert.deepEqual(t.deleted, [], 'a refused endpoint was deleted — an unknown host may be a real provider');
    const f = build(hostile);
    await f.mod.fanOutPush(PAYLOAD, '[f]');
    assert.deepEqual(f.sent.map(s => s.endpoint), ['https://fcm.googleapis.com/fcm/send/a']);
    assert.deepEqual(f.deleted, [], 'a refused endpoint was deleted by the fan-out');
});

// ── A PUSH SERVICE THAT NEVER ANSWERS MUST NOT HOLD THE HANDLER (Sep 2026 review) ─────────────────
// `sendNotification` has no timeout of its own, so one endpoint whose push service stalls holds the
// whole `allSettled` — and with it the function — until the platform kills the request. Both
// senders pass web-push's own `timeout`, so a stalled endpoint is a failed send, not a hung one.
test('a targeted send takes a caller\'s SHORTER bound, and nothing longer than the transport\'s', async () => {
    // The reset request waits on its admin push inside a 10 s answer budget; the transport's own
    // 10 s per send could never end inside it (functions-core-6). A caller may shorten the bound —
    // never lengthen it, and junk falls back to the default.
    const { mod, sent } = build([sub('a', 'uid_admin')]);
    for (const opts of [{ timeoutMs: 5000 }, { timeoutMs: 60_000 }, { timeoutMs: -1 }, { timeoutMs: 'x' }, undefined]) {
        await mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]', opts);
    }
    assert.deepEqual(sent.map((s) => s.options.timeout), [5000, 10000, 10000, 10000, 10000]);
});

test('both senders bound every send with a timeout', async () => {
    const { mod, sent } = build([sub('a', 'uid_admin'), sub('b', 'uid_other')]);
    await mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]');
    await mod.fanOutPush(PAYLOAD, '[t]');
    assert.equal(sent.length, 3);
    for (const s of sent) {
        assert.ok(s.options && Number.isFinite(s.options.timeout) && s.options.timeout > 0 && s.options.timeout <= 15000,
            `a send went out with no bounded timeout: ${JSON.stringify(s.options)}`);
    }
});

// ── EVERY NOTICE SAYS HOW LONG IT STAYS TRUE (Oct 2026 production review) ──────────────────────────
// web-push's default TTL is four weeks. A phone off over a deadline showed "hours cut-off today" days
// late. Both senders now pass a per-feature TTL; an unknown tag gets a day, never the default.
test('both senders pass a finite TTL — never web-push\'s four-week default', async () => {
    const { mod, sent } = build([sub('a', 'uid_admin'), sub('b', 'uid_other')]);
    await mod.sendTargetedPush(PAYLOAD, ['uid_admin'], '[t]');
    await mod.fanOutPush({ ...PAYLOAD, tag: 'pay-reminder' }, '[t]');
    await mod.fanOutPush({ ...PAYLOAD, tag: 'something-new' }, '[t]');
    assert.equal(sent.length, 5);
    for (const s of sent) assert.ok(Number.isFinite(s.options.TTL) && s.options.TTL > 0 && s.options.TTL < 2419200, JSON.stringify(s.options));
    assert.equal(sent[0].options.TTL, 6 * 3600, 'a reset-request queue depth is stale within hours');
    assert.ok(sent.slice(1, 3).every(s => s.options.TTL <= 12 * 3600), '"cut-off today" must not outlive the day');
    assert.ok(sent.slice(3).every(s => s.options.TTL === 24 * 3600), 'an unknown tag gets a day');
});

// "every notification feature has its own TTL" was retired on 18 Dec 2026 (docs-notifs proposal A): a feature's TTL is a
// field of its own row in push-notices.js, and a row without one makes the module refuse to load — so every suite here
// and the deploy fail before any send could fall back to a day. The table of TTLs is DERIVED from those rows.

// Whole-app review, H4 — the leaver sweep's last step. Deletes exactly the records the account owns:
// one more would cost somebody else their notifications, one fewer keeps broadcasting to a leaver.
describe('releasePushForOwner deletes the records one account owns, and nothing else', () => {
    test('every record that uid owns, and only those', async () => {
        const { mod, deleted, queries } = build([sub('a1', 'uid_leaver'), sub('a2', 'uid_leaver'), sub('b1', 'uid_other'), sub('c1')]);
        assert.equal(await mod.releasePushForOwner('uid_leaver'), 2);
        assert.deepEqual(deleted.sort(), ['a1', 'a2']);
        assert.deepEqual(queries, ['uid_leaver'], 'one owner query, never a scan of the collection');
    });

    test('no uid deletes nothing and asks nothing', async () => {
        const { mod, deleted, queries } = build([sub('c1'), sub('a1', 'uid_leaver')]);
        for (const bad of ['', null, undefined]) assert.equal(await mod.releasePushForOwner(/** @type {any} */ (bad)), 0);
        assert.deepEqual(deleted, []);
        assert.deepEqual(queries, [], 'an empty owner must never reach a where() — it could match the unowned records');
    });
});

// ── THE REAL web-push, AS push.js REQUIRES IT (web-push 4.0.0, Nov 2026) ──────────────────────────
// Every test above hands push.js a FAKE web-push, so none of them can see the library itself. From
// 4.0.0 it is an ES module with NO default export, and push.js is CommonJS: `require('web-push')`
// returns the module NAMESPACE (Node's require-of-ESM), whose named exports are the very functions
// the fake models. This pins that seam with the real package and no network: the namespace carries
// both functions, the library ACCEPTS the options push.js passes (it throws on any key it does not
// know, so a renamed `TTL` is a refused send, not an ignored one), the TTL and timeout reach the
// request, and a failure still carries `statusCode` for the 404/410 cleanup. `require` here is the
// file's own, rooted at REPO_ROOT_URL, so `./functions/...` resolves from the repository root.
test('the real web-push accepts what push.js sends it', async () => {
    const { createECDH, randomBytes } = await import('node:crypto');
    delete require.cache[pushPath];
    const mod = require('./functions/push.js');
    const wp = mod.getWebPush();
    assert.equal(typeof wp.setVapidDetails, 'function', 'require(\'web-push\') must expose setVapidDetails by name');
    assert.equal(typeof wp.sendNotification, 'function', 'require(\'web-push\') must expose sendNotification by name');

    const vapid = wp.generateVAPIDKeys();
    mod.setupWebPush({ value: () => vapid.privateKey }, vapid.publicKey);
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const subscription = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/real-lib-check',
        keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
    };
    const details = wp.generateRequestDetails(subscription, JSON.stringify(PAYLOAD), mod.pushSendOptions(PAYLOAD, 10000));
    assert.equal(details.headers.TTL, 6 * 3600, 'the per-feature TTL reaches the request');
    assert.equal(details.timeout, 10000, 'the per-send bound reaches the request');
    assert.match(details.headers.Authorization, /^vapid t=/, 'the VAPID details set by setupWebPush sign the request');

    const { shouldDeleteSubscription } = require('./functions/push-guards.js');
    const gone = new wp.WebPushError('Received unexpected response code', 410, {}, '', subscription.endpoint);
    assert.equal(shouldDeleteSubscription(gone.statusCode), true, 'a 410 from the real library is still a dead subscription');
});

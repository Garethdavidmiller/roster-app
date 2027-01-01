// @lane unit
/**
 * firebase-client.test.mjs — the Firestore and Auth I/O layer, driven through the REAL module.
 *
 * Run: node scripts/run-tests.mjs test/firebase-client.test.mjs   (part of `npm run test:unit`)
 *
 * WHY THIS FILE EXISTS
 *
 * `firebase-client.js` was the one part of the client no test could reach. It imports the Firebase
 * SDK from the gstatic CDN, Node refuses an `https:` specifier at resolution, and `mock.module`
 * resolves before it replaces — so every page module was tested with THIS file mocked away, and the
 * file itself was not tested at all (KNOWN_LIMITATIONS → "Test coverage gaps"). The rules
 * were tested in the emulator and the pure helpers in Node; the lines that decide WHAT is written,
 * UNDER WHICH DOCUMENT, WITH WHOSE TOKEN were covered by nothing.
 *
 * A resolve hook (`test-fixtures/firebase-sdk/resolve-gstatic.mjs`) now answers those URLs with a
 * recording fake of the three SDK modules, so the real `firebase-client.js` loads and runs here.
 *
 * WHAT IS COVERED, AND WHY THOSE
 *
 * Not everything: a test for every export would be brittle code by the yard. The calls chosen are
 * the ones where a wrong answer costs ACCESS, IDENTITY or a CREDENTIAL, organised by that cost —
 *
 *   · a push subscription carries its OWNER, or nobody can ever delete it but an admin;
 *   · a work email and a password stamp land under the MEMBER'S OWN document, and a stale claim is
 *     refreshed once and retried rather than failing for good;
 *   · a password that has changed is never reported as unchanged because a bookkeeping write failed;
 *   · re-authentication tries the surname default first when the typed text spells it, and a
 *     transient failure stops at once rather than sending the second candidate behind it;
 *   · the admin endpoints are called with a FORCE-REFRESHED token, and the public reset request is
 *     called with NONE;
 *   · the fire-and-forget writers never throw into the page that called them.
 */
import { register } from 'node:module';
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

register('./test-fixtures/firebase-sdk/resolve-gstatic.mjs', REPO_ROOT_URL);

const { state, resetState, signIn, goOnline } = await import('../test-fixtures/firebase-sdk/state.mjs');
const { SERVER_TS, fakeTimestamp } = await import('../test-fixtures/firebase-sdk/firebase-firestore.mjs');
const { monthKey, prevMonthKey, dayKey } = await import('../usage-stats.js');
const { perfSampleKey } = await import('../perf-stats.js');

// fetch is global in the browser and the module calls it through fetch-timeout.js; record every call.
/** @type {Array<{ url: string, init: any }>} */
const fetches = [];
let fetchReply = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
globalThis.fetch = async (url, init = {}) => { fetches.push({ url: String(url), init }); return fetchReply(); };

const fc = await import('../firebase-client.js');
// The same module instance firebase-client.js imports, so its write gate is the one read here.
const { hasUnconfirmedWrite, _resetUnconfirmedWrites, SIGNED_OUT_CODE, UNCONFIRMED_CODE } = await import('../claim-retry.js');

const MEMBER = 'L. Spexample';
beforeEach(() => {
    resetState();
    fetches.length = 0;
    fetchReply = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
});

const writes = (prefix) => state.ops.filter((o) => o.path.startsWith(prefix));
const keyBytes = (n, fill) => new Uint8Array(n).fill(fill).buffer;
const subscription = (endpoint, { p256dh = keyBytes(65, 1), auth = keyBytes(16, 2) } = {}) =>
    ({ endpoint, getKey: (k) => (k === 'p256dh' ? p256dh : auth) });

// push subscriptions

describe('a push subscription carries its owner', () => {
    test('the signed-in uid is stamped, so only that identity can delete it', async () => {
        signIn({ uid: 'uid_spexample' });
        await fc.savePushSubscription(subscription('https://push.example/abc'));
        const [w] = writes('pushSubscriptions/');
        assert.equal(w.data.owner, 'uid_spexample');
        assert.equal(w.data.subscribedAt, SERVER_TS, 'the server clock, never the device');
    });

    test('signed out, the field is ABSENT rather than null', async () => {
        // The rule treats `owner` as optional for old documents; a written null would be a value the
        // rule has to reason about, and a delete check against it would be a question with no owner.
        await fc.savePushSubscription(subscription('https://push.example/abc'));
        const [w] = writes('pushSubscriptions/');
        assert.equal('owner' in w.data, false);
    });

    test('the document id is a hash of the endpoint, not the endpoint', async () => {
        // An endpoint is a bearer capability for pushing to that device; the id is readable in
        // places the payload is not.
        signIn();
        await fc.savePushSubscription(subscription('https://push.example/secret-path'));
        const [w] = writes('pushSubscriptions/');
        assert.match(w.path, /^pushSubscriptions\/[0-9a-f]{20}$/);
        assert.ok(!w.path.includes('secret-path'));
    });

    test('keys are URL-safe base64, which is what the push transport decodes', async () => {
        signIn();
        await fc.savePushSubscription(subscription('https://push.example/abc', { p256dh: keyBytes(65, 0xfb), auth: keyBytes(16, 0xff) }));
        const [w] = writes('pushSubscriptions/');
        for (const v of Object.values(w.data.keys)) assert.match(v, /^[A-Za-z0-9_-]+$/, 'no +, / or = padding');
    });

    test('a subscription without keys THROWS and writes nothing', async () => {
        // A silent skip used to let the caller mark the device subscribed with no server record.
        signIn();
        await assert.rejects(fc.savePushSubscription(subscription('https://push.example/abc', { p256dh: null })), /missing-keys/);
        assert.deepEqual(writes('pushSubscriptions/'), []);
    });

    test('deleting removes the document the save wrote', async () => {
        signIn();
        await fc.savePushSubscription(subscription('https://push.example/abc'));
        await fc.deletePushSubscription('https://push.example/abc');
        const [save, del] = writes('pushSubscriptions/');
        assert.equal(del.op, 'delete');
        assert.equal(del.path, save.path, 'the same hashed id both ways');
    });
    test('with no owner session it REFUSES at once and writes nothing (48-hour review)', async () => {
        // No user, or an anonymous one, can never satisfy the owner-only delete rule;
        // the caller (releaseDevicePush) needs to know NOW, not after a round trip, to drop the
        // browser subscription instead.
        await assert.rejects(fc.deletePushSubscription('https://push.example/abc'), /no-owner-session/);
        signIn().isAnonymous = true;
        await assert.rejects(fc.deletePushSubscription('https://push.example/abc'), /no-owner-session/);
        assert.deepEqual(writes('pushSubscriptions/'), [], 'a doomed delete is not attempted');
    });
});

// a member's own documents

describe('a work email is written under the member it belongs to', () => {
    test('doc id and field agree, the time is the server\'s, and other fields survive', async () => {
        signIn();
        state.docs.set(`staffContact/${MEMBER}`, { memberName: MEMBER, workEmail: 'old@chilternrailways.co.uk', note: 'kept' });
        await fc.saveStaffContact(MEMBER, 'new@chilternrailways.co.uk');
        const [w] = writes('staffContact/');
        assert.equal(w.path, `staffContact/${MEMBER}`);
        assert.deepEqual(w.data, { memberName: MEMBER, workEmail: 'new@chilternrailways.co.uk', updatedAt: SERVER_TS });
        assert.deepEqual(w.opts, { merge: true });
        assert.equal(state.docs.get(`staffContact/${MEMBER}`).note, 'kept');
    });

    test('a stale claim is refreshed ONCE and the write retried', async () => {
        // A member provisioned since their token was minted holds no name claim yet; without the
        // retry their first save is refused until the hourly refresh.
        signIn();
        state.failNext.set('staffContact/', 'permission-denied');
        await fc.saveStaffContact(MEMBER, 'a@chilternrailways.co.uk');
        assert.equal(writes('staffContact/').length, 2, 'refused, then retried');
        assert.deepEqual(state.authOps.filter((o) => o.op === 'getIdToken'), [{ op: 'getIdToken', force: true }]);
    });

    test('a refusal that survives the refresh is surfaced, not swallowed', async () => {
        signIn();
        state.failNext.set('staffContact/', { code: 'permission-denied', times: 2 });
        await assert.rejects(fc.saveStaffContact(MEMBER, 'a@chilternrailways.co.uk'), (e) => e.code === 'permission-denied');
        assert.equal(writes('staffContact/').length, 2, 'one retry, not a loop');
    });

    test('signed out, a refusal is NOT retried — there is no token to refresh', async () => {
        state.failNext.set('staffContact/', 'permission-denied');
        await assert.rejects(fc.saveStaffContact(MEMBER, 'a@chilternrailways.co.uk'));
        assert.equal(writes('staffContact/').length, 1);
    });
});

// OFFLINE, A WRITE IS ANSWERED ONLY WHEN THE CONNECTION COMES BACK (12 Dec 2026)
// The fake SDK used to resolve an offline write at once, so "Saving…" → "Saved" passed here while the phone sat on
// "Saving…" until it had signal. These pin the fake to the real SDK's shape, through the real module: the write is in
// the cache at once (a read sees it, pending), and its promise settles only when the server has it.
describe('offline, a write waits for the connection — as the real SDK does', () => {
    /** Has `p` settled yet? Asked after the microtasks it could have used have run. @param {Promise<unknown>} p */
    const settledYet = async (p) => { let done = false; p.then(() => { done = true; }, () => { done = true; }); await new Promise((r) => setTimeout(r, 0)); return done; };

    test('a save is in the cache at once, and answered only once online', async () => {
        signIn();
        state.fromCache = true;
        const saving = fc.saveStaffContact(MEMBER, 'a@chilternrailways.co.uk');
        assert.equal(await settledYet(saving), false, 'an offline save was answered before the server could have had it');
        assert.equal(state.docs.get(`staffContact/${MEMBER}`)?.workEmail, 'a@chilternrailways.co.uk', 'not in this device\'s cache');
        assert.ok(state.queued.has(`staffContact/${MEMBER}`), 'the cache does not mark it as waiting to send');
        goOnline();
        await saving;
        assert.equal(state.queued.has(`staffContact/${MEMBER}`), false);
    });

    test('a removal waits too, and a refusal is the server\'s — met only once online', async () => {
        signIn();
        state.docs.set(`staffContact/${MEMBER}`, { memberName: MEMBER, workEmail: 'a@chilternrailways.co.uk' });
        state.fromCache = true;
        const removing = fc.deleteStaffContact(MEMBER);
        assert.equal(await settledYet(removing), false);
        goOnline();
        await removing;
        assert.equal(state.docs.has(`staffContact/${MEMBER}`), false);

        state.fromCache = true;
        state.failNext.set('staffContact/', { code: 'permission-denied', times: 2 });
        const refused = fc.saveStaffContact(MEMBER, 'b@chilternrailways.co.uk');
        assert.equal(await settledYet(refused), false, 'refused before it reached the server');
        goOnline();
        await assert.rejects(refused, (e) => /** @type {any} */ (e).code === 'permission-denied');
    });
});

// CLEARING A RESET REQUEST (test audit, Dec 2026)
// `clearResetRequest` had no test here at all: its delete could go out bare, with no claim retry and outside the
// write gate, and all 96 passed. It is the admin's write, and the admin's claim is the one most often newer
// than the token on the device that has just been made an admin's.
describe('clearing a reset request the admin has actioned', () => {
    test('deletes that member\'s request, and only that', async () => {
        signIn();
        await fc.clearResetRequest(MEMBER);
        const all = writes('resetRequests/');
        assert.equal(all.length, 1);
        assert.equal(all[0].op, 'delete');
        assert.equal(all[0].path, `resetRequests/${MEMBER}`);
    });

    test('a stale claim is refreshed ONCE and the clear retried, as every other write is', async () => {
        signIn();
        state.failNext.set('resetRequests/', 'permission-denied');
        await fc.clearResetRequest(MEMBER);
        assert.equal(writes('resetRequests/').length, 2, 'refused, then retried');
        assert.deepEqual(state.authOps.filter((o) => o.op === 'getIdToken'), [{ op: 'getIdToken', force: true }]);
    });

    test('a refusal that survives the refresh reaches the caller — the card must not say it was cleared', async () => {
        signIn();
        state.failNext.set('resetRequests/', { code: 'permission-denied', times: 2 });
        await assert.rejects(fc.clearResetRequest(MEMBER), (e) => e.code === 'permission-denied');
    });
});

// A WRITE THE RULES REFUSED STAYS A REFUSAL (review, 17 Nov 2026)
// Refusal and revocation at once: the write is refused, the forced refresh is refused because the
// account was disabled or its sessions revoked, and the SDK signs the account out BEFORE the refresh
// re-throws. With the sign-out watch around the whole retry, that sign-out won: the refusal was
// reported "not confirmed" and every later write on the page was refused until a reload, for a write
// whose outcome was never in doubt. Through the real withClaimRetry, with the fake SDK in that order.
describe('a write the rules refused stays a refusal when the token refresh signs the account out', () => {
    test('the caller gets the refusal, nothing is retried, and the next write is let through', async () => {
        const who = 'A. Person';
        _resetUnconfirmedWrites();
        try {
            signIn({ refreshRefusedWith: 'auth/user-disabled' });
            state.failNext.set('staffContact/', 'permission-denied');
            await assert.rejects(fc.saveStaffContact(who, 'a.person@chilternrailways.co.uk'), (e) => e.code === 'permission-denied');
            assert.equal(writes('staffContact/').length, 1, 'the refresh was refused, so the write was never retried');
            assert.deepEqual(state.authOps.filter((o) => o.op === 'getIdToken'), [{ op: 'getIdToken', force: true }]);
            assert.equal(state.currentUser, null, 'the refused refresh signed the account out, as the SDK does');
            assert.equal(hasUnconfirmedWrite(), false,
                'a refused write was counted as one of unknown outcome, so every later write on the page is refused until a reload');
            signIn();
            await fc.saveStaffContact(who, 'a.person@chilternrailways.co.uk');
            assert.equal(writes('staffContact/').length, 2, 'signed in again, the next write goes out');
        } finally {
            _resetUnconfirmedWrites();
        }
    });
});

// …AND A RETRY IS NEVER MADE AS ANOTHER ACCOUNT (17 Nov 2026)
// A shared browser: another tab signs a different member in while the forced refresh is on its way. The
// retry went out as THEM — the SDK attaches whoever is signed in when a request is made — and was then
// reported "not confirmed", which also refused every later write on the page. The first attempt was
// refused, so nothing was written: the refusal stands, and the next write is let through.
describe('a retry is never sent as an account that signed in during the token refresh', () => {
    test('the refusal is passed on, nothing is sent as the other account, and the page can still write', async () => {
        const who = 'A. Person';
        _resetUnconfirmedWrites();
        try {
            signIn({ uid: 'uid_first', refreshSwitchesTo: 'uid_second' });
            state.failNext.set('staffContact/', 'permission-denied');
            await assert.rejects(fc.saveStaffContact(who, 'a.person@chilternrailways.co.uk'), (e) => e.code === 'permission-denied');
            assert.equal(writes('staffContact/').length, 1, 'a second write went out — as the account that signed in meanwhile');
            assert.equal(state.currentUser?.uid, 'uid_second', 'premise: another account is signed in now');
            assert.equal(hasUnconfirmedWrite(), false, 'a refused write that was never retried is not one of unknown outcome');
            signIn();
            await fc.saveStaffContact(who, 'a.person@chilternrailways.co.uk');
            assert.equal(writes('staffContact/').length, 2, 'the page\'s next write is let through');
        } finally {
            _resetUnconfirmedWrites();
        }
    });
});

// THE ACCOUNT GOES WHILE A WRITE IS OUT — RUN, NOT READ (test audit, gaps closed 22 Dec 2026)
// Two lines of firebase-client.js were held only by claim-retry.test.mjs READING them: `writeWithClaimRetry` going
// through the write gate, and the push record's save being bounded by its account. With either removed every test
// that RAN the module passed. These run them: a write held open by the fake SDK, and the account taken away.
describe('the account goes while a write is still out', () => {
    /** The account changes under the page, as the SDK reports it: `user` is current, and every listener is told. */
    const accountBecomes = (/** @type {any} */ user) => { state.currentUser = user; for (const told of [...state.authListeners]) told(user); };
    /** How `p` stands once everything already due has run: 'waiting', 'answered', or the code it rejected with. */
    const standing = async (/** @type {Promise<unknown>} */ p) => {
        let s = 'waiting';
        p.then(() => { s = 'answered'; }, (e) => { s = e?.code ?? String(e); });
        await new Promise((r) => setTimeout(r, 0));
        return s;
    };
    /** Wait until the fake SDK has been SENT a write under `prefix` (a save may hash or read first). */
    const sent = async (/** @type {string} */ prefix) => {
        for (let i = 0; i < 200 && !writes(prefix).length; i++) await new Promise((r) => setTimeout(r, 0));
        assert.equal(writes(prefix).length, 1, `premise: one write under ${prefix} was sent and is waiting for its answer`);
    };

    test('a save left unanswered is reported as signed out — and every later write on the page is refused UNSENT', async () => {
        _resetUnconfirmedWrites();
        let acknowledge = () => {};
        try {
            signIn({ uid: 'uid_first' });
            state.holdNext.set('staffContact/', new Promise((r) => { acknowledge = () => r(undefined); }));
            const saving = fc.saveStaffContact(MEMBER, 'a@chilternrailways.co.uk');
            await sent('staffContact/');
            assert.equal(await standing(saving), 'waiting', 'premise: the server has not answered');
            accountBecomes(null);
            assert.equal(await standing(saving), SIGNED_OUT_CODE, 'the save went on waiting for an account that has gone');
            assert.equal(hasUnconfirmedWrite(), true, 'a write that may still send was not counted — the next one can land beside it');
            // The same member signs back in on the same page: the held write may now send, so nothing new may.
            signIn({ uid: 'uid_first' });
            for (const [what, write] of /** @type {Array<[string, () => Promise<unknown>]>} */ ([
                ['a work email', () => fc.saveStaffContact(MEMBER, 'b@chilternrailways.co.uk')],
                ['a work email removed', () => fc.deleteStaffContact(MEMBER)],
                ['the password stamp', () => fc.savePasswordSetAt(MEMBER)],
                ['a reset request cleared', () => fc.clearResetRequest(MEMBER)],
                ['a page\'s own write', () => fc.writeWithClaimRetry(async () => { state.ops.push({ op: 'set', path: 'overrides/x' }); })],
            ])) {
                assert.equal(await standing(write()), UNCONFIRMED_CODE, `${what} was let through after an unconfirmed write`);
            }
            assert.deepEqual(state.ops.map((o) => o.path), [`staffContact/${MEMBER}`], 'only the first save was ever sent');
        } finally {
            acknowledge();
            _resetUnconfirmedWrites();
        }
    });

    for (const [how, next] of /** @type {Array<[string, any]>} */ ([
        ['signs out', null],
        ['is replaced by another account', { uid: 'uid_second', email: 'other@myb-roster.local', getIdToken: async () => 'other-token' }],
    ])) {
        test(`the push record's save stops waiting when its account ${how} — the bell is not left on "Enabling…"`, async () => {
            let acknowledge = () => {};
            try {
                signIn({ uid: 'uid_first' });
                state.holdNext.set('pushSubscriptions/', new Promise((r) => { acknowledge = () => r(undefined); }));
                const saving = fc.savePushSubscription(subscription('https://push.example/abc'));
                await sent('pushSubscriptions/');
                assert.equal(writes('pushSubscriptions/')[0].data.owner, 'uid_first', 'premise: stamped with the account it was sent as');
                assert.equal(await standing(saving), 'waiting', 'premise: the server has not answered');
                accountBecomes(next);
                assert.equal(await standing(saving), SIGNED_OUT_CODE, 'the save went on waiting for an account that has gone');
            } finally {
                acknowledge();
            }
        });
    }

    // A DOCUMENT UPLOAD, through the real module (test audit, 22 Dec 2026). The fake SDK had no Storage, so the two
    // lines that tie an upload to its account were held only by a test that read their source text.
    /** A one-page PDF as a picker hands it over: the signature the client checks, then some bytes. */
    const pdf = () => new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 1, 2, 3])], 'huddle.pdf', { type: 'application/pdf' });

    for (const [how, next] of /** @type {Array<[string, any]>} */ ([
        ['signs out', null],
        ['is replaced by another account', { uid: 'uid_second', email: 'other@myb-roster.local', getIdToken: async () => 'other-token' }],
    ])) {
        test(`an upload's record stops waiting when its account ${how} — and its file is kept, because the record may still land`, async () => {
            let acknowledge = () => {};
            try {
                signIn({ uid: 'uid_first' });
                state.holdNext.set('huddles/', new Promise((r) => { acknowledge = () => r(undefined); }));
                const uploading = fc.uploadHuddle('2026-12-22', pdf(), 'G. Miller');
                await sent('huddles/');
                const [file] = state.storageOps;
                assert.equal(file?.op, 'upload', 'premise: the file went to Storage before the record was written');
                assert.equal(writes('huddles/')[0].data.storagePath, file.path, 'premise: the record names that file');
                assert.equal(await standing(uploading), 'waiting', 'premise: the server has not answered');
                accountBecomes(next);
                assert.equal(await standing(uploading), SIGNED_OUT_CODE, 'the upload went on waiting for an account that has gone');
                assert.deepEqual(state.storageOps.filter((o) => o.op === 'delete'), [], 'the file was deleted under a record that may still name it');
            } finally {
                acknowledge();
            }
        });
    }

    test('a file Storage refuses on a stale claim is sent once more, after a FORCED token refresh — and never a third time', async () => {
        signIn({ uid: 'uid_first' });
        state.storageFailNext = { code: 'storage/unauthorized', times: 1 };
        await fc.uploadHuddle('2026-12-22', pdf(), 'G. Miller');
        assert.deepEqual(state.storageOps.filter((o) => o.op === 'upload').map((o) => o.uid), ['uid_first', 'uid_first'], 'one refusal, one retry');
        assert.deepEqual(state.authOps.filter((o) => o.op === 'getIdToken').map((o) => o.force), [true], 'the retry went out on the old token');
        assert.equal(writes('huddles/').length, 1, 'the record was written once the file was in');

        resetState();
        signIn({ uid: 'uid_first' });
        state.storageFailNext = { code: 'storage/unauthorized', times: 2 };
        await assert.rejects(fc.uploadHuddle('2026-12-22', pdf(), 'G. Miller'), { code: 'storage/unauthorized' });
        assert.equal(state.storageOps.filter((o) => o.op === 'upload').length, 2, 'a refused file is retried once, not for ever');
        assert.deepEqual(writes('huddles/'), [], 'a record was written for a file Storage never took');
    });
});

describe('the password stamp', () => {
    test('writes ONLY passwordSetAt, on the server clock, merged so a server resetAt survives', async () => {
        signIn();
        state.docs.set(`passwordStatus/${MEMBER}`, { resetAt: 'server-wrote-this' });
        await fc.savePasswordSetAt(MEMBER);
        const [w] = writes('passwordStatus/');
        assert.equal(w.path, `passwordStatus/${MEMBER}`);
        assert.deepEqual(w.data, { passwordSetAt: SERVER_TS });
        assert.deepEqual(w.opts, { merge: true });
        assert.equal(state.docs.get(`passwordStatus/${MEMBER}`).resetAt, 'server-wrote-this');
    });
});

// credentials

describe('every member\'s password status (the admin\'s table)', () => {
    test('a row is named by its document id — a stored `memberName` field can never rename it', async () => {
        // The id is what the rules bind and what the table acts on; getResetRequests put the id last
        // for this reason at v18.94, and this read still put the stored field over it.
        signIn();
        state.docs.set(`passwordStatus/${MEMBER}`, { memberName: 'Somebody Else', passwordSetAt: fakeTimestamp(5) });
        const rows = await fc.getAllPasswordStatus();
        assert.equal(rows.length, 1);
        assert.equal(rows[0].memberName, MEMBER);
        assert.equal(rows[0].passwordSetAt.toMillis(), 5, 'and the rest of the record is kept');
    });
});

// A deadline belongs on the password change alone (settings-ops-2): the stamp is a Firestore write that
// settles only when the server acknowledges it, and timed with the change it turned a changed password
// into "we couldn't confirm" wherever commits were slow. The forced overlay times this call.
describe('changing your own password, with the stamp left to finish on its own', () => {
    test('resolves once the password has changed, while its stamp is still unacknowledged', async () => {
        signIn({ uid: 'uid_spexample' });
        /** @type {(v?: any) => void} */ let acknowledge = () => {};
        state.holdNext.set('passwordStatus/', new Promise((r) => { acknowledge = r; }));
        // Raced, so a call that waits for the stamp FAILS here rather than hanging the file.
        const out = await Promise.race([fc.changeOwnPassword(MEMBER, 'a-new-passphrase'),
            new Promise((_, reject) => setTimeout(() => reject(new Error('it waited for the stamp')), 1000))]);
        assert.deepEqual(state.authOps.find((o) => o.op === 'updatePassword'), { op: 'updatePassword', uid: 'uid_spexample', pw: 'a-new-passphrase' });
        let settled = false;
        out.stamp.then(() => { settled = true; });
        await new Promise((r) => setImmediate(r));
        assert.equal(settled, false, 'premise: the stamp is still on its way');
        // …and every page's update reload waits for it (review, 11 Nov 2026): the forced change, on any
        // page, used to leave it to a reload that could drop it.
        const { backgroundWritesInFlight } = await import('../claim-retry.js');
        assert.equal(backgroundWritesInFlight(), 1, 'the record is not counted, so a release could reload over it');
        acknowledge();
        assert.equal(await out.stamp, true, 'and it is recorded once acknowledged');
        assert.equal(backgroundWritesInFlight(), 0, 'and no longer counted');
        assert.deepEqual(writes('passwordStatus/').map((w) => w.data), [{ passwordSetAt: SERVER_TS }]);
    });

    // Sign-in sends what was typed TRIMMED (credentialCandidatesFor), so the one door every surface sets a password
    // through stores it trimmed too: a pasted trailing space kept would be a password nobody could ever send.
    test('the new password is stored trimmed, as sign-in will send it', async () => {
        signIn({ uid: 'uid_spexample' });
        await fc.changeOwnPassword(MEMBER, ' Abcdefgh1 ');
        assert.deepEqual(state.authOps.find((o) => o.op === 'updatePassword'), { op: 'updatePassword', uid: 'uid_spexample', pw: 'Abcdefgh1' });
    });

    test('a stamp that fails settles false — it never rejects, because the password changed', async () => {
        signIn();
        state.failNext.set('passwordStatus/', 'unavailable');
        const out = await fc.changeOwnPassword(MEMBER, 'a-new-passphrase');
        assert.equal(await out.stamp, false);
    });

    test('signed out, nothing is attempted', async () => {
        await assert.rejects(fc.changeOwnPassword(MEMBER, 'x'), /Not signed in/);
        assert.equal(state.authOps.filter((o) => o.op === 'updatePassword').length, 0);
        assert.deepEqual(writes('passwordStatus/'), []);
    });

    test('a password change that fails rejects, and starts no stamp', async () => {
        signIn();
        state.reauthRejects.set('update:a-new-passphrase', 'auth/requires-recent-login');
        await assert.rejects(fc.changeOwnPassword(MEMBER, 'a-new-passphrase'), /requires-recent-login/);
        assert.deepEqual(writes('passwordStatus/'), [], 'no passwordSetAt for a password that did not change');
    });
});

// own-password.js is a factory firebase-client.js builds ONCE, at module load — so the one thing the
// re-export could get wrong is WHOSE password: a user captured at build would be nobody, for good.
describe('own-password.js — the factory behind the two re-exports', () => {
    test('it reads the signed-in user at CALL time, never one captured when it was built', async () => {
        const { buildPasswordClient } = await import('../own-password.js');
        const auth = { currentUser: /** @type {any} */ (null) };
        /** @type {any[]} */ const updates = [];
        const client = buildPasswordClient({ auth, reauthenticateWithCredential: async () => {},
            EmailAuthProvider: { credential: (/** @type {string} */ e, /** @type {string} */ p) => ({ e, p }) },
            updatePassword: async (/** @type {any} */ u, /** @type {string} */ pw) => { updates.push([u.uid, pw]); },
            savePasswordSetAt: async () => {}, trackBackgroundWrite: (/** @type {any} */ p) => p });
        await assert.rejects(client.changeOwnPassword(MEMBER, 'a-new-passphrase'), /Not signed in/);
        auth.currentUser = { uid: 'uid_later', email: 'l.spexample@myb-roster.local' };
        await client.changeOwnPassword(MEMBER, 'a-new-passphrase');
        assert.deepEqual(updates, [['uid_later', 'a-new-passphrase']]);
    });
});

// Another tab on a shared browser can change `auth.currentUser`, while the page's member comes from its
// local session; the forced change calls changeOwnPassword with no re-authentication. Without the check,
// a colleague's password could be set to what this member typed — and stamped as this member's.
describe('the password calls act on the page member\'s OWN account, or send nothing (audit A3/B4)', () => {
    const coded = (/** @type {any} */ e) => e?.code === 'myb/account-mismatch';
    for (const [who, user] of /** @type {const} */ ([
        ['a colleague signed in from another tab', { uid: 'uid_colleague', email: 'g.miller@myb-roster.local' }],
        ['an account with no email', { uid: 'calendar-viewer', email: null }],
    ])) {
        test(`${who}: both refuse, coded, before anything is sent`, async () => {
            signIn(/** @type {any} */ (user));
            await assert.rejects(fc.changeOwnPassword(MEMBER, 'a-new-passphrase'), coded);
            await assert.rejects(fc.reauthenticateWithPassword(MEMBER, 'SPEXAMPLE'), coded);
            assert.deepEqual(state.authOps.filter((o) => o.op === 'updatePassword' || o.op === 'reauthenticate'), [],
                'a credential call went to an account that is not the page member\'s');
            assert.deepEqual(writes('passwordStatus/'), [], 'a stamp was started for a password that was not changed');
        });
    }

    test('no member named is nobody\'s account either — refused the same way, not a TypeError', async () => {
        signIn();
        await assert.rejects(fc.changeOwnPassword(/** @type {any} */ (undefined), 'a-new-passphrase'), coded);
        assert.deepEqual(state.authOps.filter((o) => o.op === 'updatePassword'), []);
    });

    test('…and both pages word the refusal through their shared ladder — never as a wrong password', async () => {
        // A credential rejection reads "Current password incorrect … ask the admin to reset it", which
        // would send a member whose password is fine to an admin reset.
        const { passwordChangeFailure, isCredentialRejection } = await import('../auth-identity.js');
        assert.equal(isCredentialRejection('myb/account-mismatch'), false);
        for (const reauthed of [false, true]) {
            assert.doesNotMatch(passwordChangeFailure('myb/account-mismatch', reauthed).message, /incorrect/i);
        }
    });
});

describe('re-authentication before a password change', () => {
    // The candidate list is the sign-in's own, so it carries the sign-in's ORDER (v26.12): when the
    // typed text spells the surname, the default goes first, because the typed text can then never be
    // the account's password (auth-identity.js → credentialCandidatesFor).
    const reauthTried = () => state.authOps.filter((o) => o.op === 'reauthenticate').map((o) => o.pw);

    test('an un-migrated member typing the surname in capitals re-authenticates at the FIRST attempt, with the default', async () => {
        signIn();
        state.reauthRejects.set('SPEXAMPLE', 'auth/wrong-password');   // the typed text is not the password
        await fc.reauthenticateWithPassword(MEMBER, 'SPEXAMPLE');
        assert.deepEqual(reauthTried(), ['spexample']);
    });

    test('a member with a chosen password who types the surname is refused after BOTH candidates', async () => {
        signIn();
        state.reauthRejects.set('spexample', 'auth/wrong-password');
        state.reauthRejects.set('SPEXAMPLE', 'auth/wrong-password');
        await assert.rejects(fc.reauthenticateWithPassword(MEMBER, 'SPEXAMPLE'), (e) => e.code === 'auth/wrong-password');
        assert.deepEqual(reauthTried(), ['spexample', 'SPEXAMPLE'], 'the typed value is still tried, after the default');
    });

    test('a TRANSIENT failure stops at once — the typed value is not tried behind a network error', async () => {
        // Retrying on a rate-limit or an outage duplicates traffic and ends on a misleading error.
        signIn();
        state.reauthRejects.set('spexample', 'auth/network-request-failed');
        await assert.rejects(fc.reauthenticateWithPassword(MEMBER, 'SPEXAMPLE'), (e) => e.code === 'auth/network-request-failed');
        assert.deepEqual(reauthTried(), ['spexample']);
    });

    test('it re-authenticates the SIGNED-IN account, with that account\'s email', async () => {
        signIn({ email: 'l.spexample@myb-roster.local' });
        await fc.reauthenticateWithPassword(MEMBER, 'my-password');
        assert.equal(state.authOps.find((o) => o.op === 'reauthenticate').email, 'l.spexample@myb-roster.local');
    });
});

// the server endpoints

describe('admin endpoints are called with a FORCE-REFRESHED token', () => {
    // A token minted before the admin claim was revoked is still valid by signature for up to an
    // hour; forcing the refresh is the client half of `checkRevoked` on the server.
    const cases = [
        { name: 'resetMemberPassword', run: () => fc.resetMemberPassword(MEMBER), method: 'POST', url: /\/resetMemberPassword$/ },
        { name: 'issueRecoveryCode', run: () => fc.issueRecoveryCode(MEMBER), method: 'POST', url: /\/issueRecoveryCode$/ },
        { name: 'getSignInStats', run: () => fc.getSignInStats(), method: 'GET', url: /\/getSignInStats$/ },
        { name: 'getAccountSetupGaps', run: () => fc.getAccountSetupGaps(), method: 'GET', url: /\/getAccountSetupGaps$/ },
    ];
    for (const c of cases) {
        test(`${c.name}: forced refresh, bearer header, ${c.method}`, async () => {
            signIn({ token: 'fresh-admin-token' });
            await c.run();
            assert.deepEqual(state.authOps.filter((o) => o.op === 'getIdTokenResult'), [{ op: 'getIdTokenResult', force: true }]);
            assert.equal(fetches.length, 1);
            assert.match(fetches[0].url, c.url);
            assert.equal(fetches[0].init.method, c.method);
            assert.equal(fetches[0].init.headers.Authorization, 'Bearer fresh-admin-token');
        });
        test(`${c.name}: signed out, nothing is sent`, async () => {
            // A write's says it was never sent (operations-reset.js and -code.js turn that into a reason, not a bare Retry).
            await assert.rejects(c.run(), c.method === 'POST' ? /not sent/ : /Not signed in/);
            assert.equal(fetches.length, 0);
        });
        test(`${c.name}: a refusal from the server is an error, never a result`, async () => {
            signIn();
            fetchReply = () => new Response('Forbidden', { status: 403 });
            await assert.rejects(c.run(), /Server responded 403/);
        });
    }

    test('the reset carries exactly the member — a reset always signs them out, so there is no choice to send', async () => {
        // The `revoke` option and its body field went with the server's (functions-core, Nov 2026):
        // the "Phase-2 migration nudge" they served never did anything (AUTH_AND_SESSIONS.md → "The forced password overlay": a reset does not compel).
        signIn();
        await fc.resetMemberPassword(MEMBER);
        assert.deepEqual(JSON.parse(fetches[0].init.body), { member: MEMBER });
    });

    test('a code carries the member, and a lost phone only for `true` itself: anything else would shut the account out', async () => {
        signIn();
        await fc.issueRecoveryCode(MEMBER, { lostDevice: /** @type {any} */ ('yes') });
        await fc.issueRecoveryCode(MEMBER, { lostDevice: true });
        assert.deepEqual(fetches.map((f) => JSON.parse(f.init.body)), [{ member: MEMBER }, { member: MEMBER, lostDevice: true }]);
    });

    test('the two reads carry no body at all', async () => {
        signIn();
        await fc.getSignInStats();
        await fc.getAccountSetupGaps();
        assert.ok(fetches.every((f) => f.init.body === undefined));
    });
});

// The callers are account-calls.js's (Nov 2026, moved out at firebase-client.js's cap), built
// once against THIS module's `auth`. Every test above drives them through the re-export; this pins
// that the factory reads the handle it is given, at call time, rather than one of its own.
describe('account-calls.js — built with the auth it is handed', () => {
    test('an auth with nobody signed in sends nothing, whichever caller', async () => {
        const { buildAccountCalls, RESET_NOT_SENT } = await import('../account-calls.js');
        const calls = buildAccountCalls({ auth: { currentUser: null } });
        await assert.rejects(calls.getAccountSetupGaps(), /Not signed in/);
        // A Reset says it was never sent, as a failed renewal does (whole-app review, 24 Nov 2026), not a bare error.
        for (const write of [calls.resetMemberPassword, calls.issueRecoveryCode]) {
            await assert.rejects(write(MEMBER), (/** @type {any} */ e) => e.code === RESET_NOT_SENT && /not sent/.test(e.message));
        }
        assert.equal(fetches.length, 0);
        assert.deepEqual(Object.keys(calls).sort(), ['getAccountSetupGaps', 'issueRecoveryCode', 'redeemRecoveryCode', 'requestPasswordReset', 'resetMemberPassword']);
    });
});

describe('the public calls send NO token', () => {
    test('a code is sent with the member and the new password, and nothing that says who is signed in', async () => {
        signIn({ token: 'should-not-travel' });
        await fc.redeemRecoveryCode(MEMBER, 'J7KM-42PX-QT', 'a good long one');
        assert.match(fetches[0].url, /\/redeemRecoveryCode$/);
        assert.equal(fetches[0].init.headers.Authorization, undefined);
        assert.deepEqual(JSON.parse(fetches[0].init.body), { member: MEMBER, code: 'J7KM-42PX-QT', password: 'a good long one' });
        fetchReply = () => new Response('{"error":"no","reason":"code"}', { status: 403 });
        await assert.rejects(fc.redeemRecoveryCode(MEMBER, 'J7KM-42PX-QT', 'a good long one'), /"reason":"code"/, 'the card reads the reason off the refusal');
    });

    test('even when a session exists, no Authorization header leaves the device', async () => {
        // The endpoint is unauthenticated by design; attaching a token would hand the one public
        // door a credential it never needed.
        signIn({ token: 'should-not-travel' });
        await fc.requestPasswordReset(MEMBER);
        assert.equal(fetches.length, 1);
        assert.equal(fetches[0].init.headers.Authorization, undefined);
        assert.deepEqual(JSON.parse(fetches[0].init.body), { member: MEMBER });
        assert.equal(state.authOps.filter((o) => /^getIdToken/.test(o.op)).length, 0);
    });

    // The sign-in card words a refusal by its STATUS (login-overlay.js → `resetRequestFailureLine`, audit
    // C12), and the status reaches it only in the message's first words. This pins that shape from this
    // side, so a rewording of the error here fails beside the card's parser rather than quietly turning
    // a 404 or a 503 back into "check your connection".
    for (const status of [404, 503]) {
        test(`a ${status} rejects with "Server responded ${status}" at the START of its message`, async () => {
            fetchReply = () => new Response(JSON.stringify({ error: 'refused' }), { status });
            await assert.rejects(fc.requestPasswordReset(MEMBER), (e) => new RegExp(`^Server responded ${status}\\b`).test(e?.message));
        });
    }
});

describe('the short-lived document URL', () => {
    // Held twice, and a mutation proved it: deleting the `if (!user) return null` guard leaves this
    // green, because the token getter then fails and document-url.js turns that into null before any
    // request. The guard buys a signed-out visitor an instant open; the CONTRACT below — no request,
    // fall back to the stored URL — is what this asserts, and it holds either way. What the guard ALONE
    // decides — no failure logged for a visitor who is simply signed out — is the test after it.
    test('signed out, there is no request — the stored URL is used', async () => {
        assert.equal(await fc.fetchSignedDocumentUrl('huddle'), null);
        assert.equal(fetches.length, 0);
    });

    test('…and a signed-out open is not logged as a failure to mint one (mutation audit, Dec 2026)', async (t) => {
        // What the guard alone decides, and the reason it is held: without it the token getter throws on a null
        // user and document-url.js logs "could not mint a short-lived url" for every signed-out open — a
        // fault line in the console of a station PC for something that is not a fault.
        const warn = t.mock.method(console, 'warn', () => {});
        assert.equal(await fc.fetchSignedDocumentUrl('circular'), null);
        assert.deepEqual(warn.mock.calls.map((c) => String(c.arguments[0])), [], 'a signed-out open was reported as a failure');
    });
});

// WHICH document is "the latest" (docs-notifs-1, 18 Dec 2026)
// What every member's ☰ menu, the Calendar's viewers and Operations' rows open is `orderBy('date', 'desc'), limit(1)`
// — and nothing held it: the fakes discarded orderBy, so the client flipped to 'asc' (the OLDEST document still kept)
// passed every test. The fake SDK now applies it, and these read through the REAL firebase-client.js. The older
// document is stored LAST, so an answer in storage order is the wrong one too.
describe('the latest Huddle, Circular and Newsletter is the one with the newest date', () => {
    const URL_OF = (/** @type {string} */ id) => `https://firebasestorage.googleapis.com/v0/b/x/o/${id}.pdf`;
    /** Three of a kind, the newest in the middle and the oldest stored last. @param {string} col */
    const seed = (col) => {
        for (const date of ['2026-12-10', '2026-12-17', '2026-11-30']) {
            state.docs.set(`${col}/${date}`, { date, storageUrl: URL_OF(date), fileType: 'pdf' });
        }
    };

    for (const [col, read] of /** @type {const} */ ([
        ['huddles', 'getLatestHuddle'], ['circulars', 'getLatestCircular'], ['newsletters', 'getLatestNewsletter'],
    ])) {
        test(`${read} answers the newest-dated ${col.slice(0, -1)}, whatever order they were stored in`, async () => {
            seed(col);
            const latest = await fc[read]();
            assert.equal(latest?.date, '2026-12-17', 'not the oldest, and not whichever was stored first');
            assert.deepEqual(state.reads.at(-1), { col, wheres: [], limit: 1 }, 'one row asked for, of the whole collection');
        });
    }

    test('the Calendar\'s live Huddle listener is told the newest-dated Huddle too', async () => {
        seed('huddles');
        /** @type {any[]} */ const heard = [];
        const stop = fc.subscribeToLatestHuddle((/** @type {any} */ data, /** @type {boolean} */ fromCache) => heard.push([data?.date, fromCache]), () => {});
        await new Promise((r) => setImmediate(r));
        stop();
        assert.deepEqual(heard, [['2026-12-17', false]]);
    });
});

// the fire-and-forget writers

describe('fire-and-forget writers never throw into the page', () => {
    test('logClientError records the error, unresolved, on the server clock', async () => {
        fc.logClientError({ memberName: MEMBER, page: 'calendar', message: 'm', stack: 's', appVersion: '1', userAgent: 'ua' });
        await new Promise((r) => setImmediate(r));
        const [w] = writes('clientErrors/');
        assert.deepEqual(w.data, { memberName: MEMBER, page: 'calendar', message: 'm', stack: 's', appVersion: '1', userAgent: 'ua', timestamp: SERVER_TS, resolved: false });
    });

    test('a refused error write is swallowed', async () => {
        state.failNext.set('clientErrors/', 'permission-denied');
        assert.doesNotThrow(() => fc.logClientError({ memberName: MEMBER, page: 'p', message: 'm', stack: '', appVersion: '1', userAgent: '' }));
        await new Promise((r) => setImmediate(r));   // an unhandled rejection would fail the run here
    });

    test('a page view increments one counter in this month\'s document', async () => {
        fc.recordPageView('calendar');
        await new Promise((r) => setImmediate(r));
        const [w] = writes('analytics/');
        assert.equal(w.path, `analytics/pv_${monthKey(new Date())}`);
        assert.deepEqual(w.data.counts, { calendar: { __fake: 'increment', n: 1 } });
        assert.deepEqual(w.opts, { merge: true });
    });

    test('an active-account mark with neither a month nor a day writes nothing', async () => {
        fc.recordActiveAccount({});
        await new Promise((r) => setImmediate(r));
        assert.deepEqual(writes('analytics/'), []);
    });

    test('the analytics writers carry no identity', async () => {
        // The Usage card is deliberately anonymous: the server receives increments and never learns
        // who. A member name reaching one of these documents would reverse that design.
        signIn({ uid: 'uid_spexample', email: 'l.spexample@myb-roster.local' });
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            fc.recordPageView('calendar');
            fc.recordActiveAccount({ month: '2026-09', day: '2026-09-25' });
            fc.recordPerfSample({ page: 'calendar', metric: 'ready', bucket: 'lt1s', mode: 'browser', device: '4g' });
            mock.timers.tick(1000);   // the perf batch's flush (see the next test)
        } finally { mock.timers.reset(); }
        await new Promise((r) => setImmediate(r));
        const text = JSON.stringify(writes('analytics/'));
        assert.equal(writes('analytics/').length, 3);
        for (const id of ['uid_spexample', 'spexample', 'Spexample']) assert.ok(!text.includes(id), `found ${id}`);
    });

    test('perf samples from one open go as ONE merged write, after the burst (review F5)', async () => {
        // A Calendar open records a dozen or more samples; each used to be its own setDoc on
        // Firestore's single queue beside the roster's own reads.
        signIn({ uid: 'uid_spexample', email: 'l.spexample@myb-roster.local' });
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            fc.recordPerfSample({ page: 'calendar', metric: 'fcp',   bucket: 'lt500ms', mode: 'browser', device: '4g' });
            fc.recordPerfSample({ page: 'calendar', metric: 'ready', bucket: '1-3s',    mode: 'browser', device: '4g' });
            fc.recordPerfSample({ page: 'calendar', metric: 'ready', bucket: '1-3s',    mode: 'browser', device: '4g' });
            await new Promise((r) => setImmediate(r));
            assert.deepEqual(writes('analytics/perf_'), [], 'nothing is written while the page is still starting');
            mock.timers.tick(1000);
        } finally { mock.timers.reset(); }
        await new Promise((r) => setImmediate(r));
        const perf = writes('analytics/perf_');
        assert.equal(perf.length, 1, 'one write for the whole open');
        const samples = perf[0].data.samples;
        assert.equal(Object.keys(samples).length, 2);
        assert.deepEqual(Object.values(samples).map((v) => v.n).sort(), [1, 2], 'a repeated sample is counted, not dropped');
        assert.deepEqual(perf[0].opts, { merge: true }, 'merge — never a replace of the month\'s counters');
    });
});

// THE ADMIN SCREENS' READS (26 Sep 2026) — the gap KNOWN_LIMITATIONS recorded after the first pass.
// Each of the three is the only thing between the admin and a wrong picture: the Error Log is where
// problems are SEEN, and the two cards are how the app's own health and adoption are judged. The
// arithmetic under them is unit-tested in client-errors / usage-stats / perf-stats; what is tested
// here is the Firestore I/O around it — which documents, which query, and that housekeeping never
// takes the read down with it.

const DAY = 24 * 60 * 60 * 1000;
/** Seed one clientErrors record. */
function seedError(id, { resolved = false, ageMs = 0, resolvedAgoMs = null } = {}) {
    state.docs.set(`clientErrors/${id}`, {
        message: `err ${id}`, page: 'calendar', resolved,
        timestamp: fakeTimestamp(Date.now() - ageMs),
        ...(resolvedAgoMs === null ? {} : { resolvedAt: fakeTimestamp(Date.now() - resolvedAgoMs) }),
    });
}
const settle = () => new Promise((r) => setImmediate(r));

describe('the Error Log read', () => {
    test('unresolved errors come first, newest first, and a resolved one never hides them', async () => {
        seedError('old-open', { ageMs: 5 * DAY });
        seedError('new-open', { ageMs: 1 * DAY });
        seedError('fixed',    { resolved: true, ageMs: 0, resolvedAgoMs: DAY });   // newer than both
        const { errors, truncated } = await fc.getClientErrors();
        assert.deepEqual(errors.map((e) => e.id), ['new-open', 'old-open', 'fixed']);
        assert.equal(truncated, false);
    });

    // The 100-row cap and its `truncated` flag (limit(101), and exactly 100 is not truncated) are pinned in
    // analytics-client.test.mjs ("more than 100 unresolved is SAID"), which fails on limit(100) as these did.

    test('the retention sweep deletes only RESOLVED records past 90 days, never an open one', async () => {
        signIn();   // the admin: the sweep's clock is their ID token's issue time, and signed out there is none
        seedError('ancient-open',  { ageMs: 400 * DAY });
        seedError('expired-fixed', { resolved: true, ageMs: 200 * DAY, resolvedAgoMs: 91 * DAY });
        seedError('recent-fixed',  { resolved: true, ageMs: 60 * DAY,  resolvedAgoMs: 30 * DAY });
        seedError('legacy-fixed',  { resolved: true, ageMs: 400 * DAY });   // no resolvedAt: left alone
        const { errors } = await fc.getClientErrors();
        await settle();
        assert.deepEqual(state.ops.filter((o) => o.op === 'delete').map((o) => o.path), ['clientErrors/expired-fixed']);
        assert.ok(!errors.some((e) => e.id === 'expired-fixed'), 'and it is not shown either');
        assert.ok(errors.some((e) => e.id === 'ancient-open'), 'an unresolved error is never aged out');
    });

    test('a sweep that fails does not take the Error Log down with it', async () => {
        signIn();   // signed out there is no sweep at all, and nothing here could fail
        seedError('expired-fixed', { resolved: true, ageMs: 200 * DAY, resolvedAgoMs: 91 * DAY });
        seedError('open', { ageMs: DAY });
        state.failNext.set('clientErrors/expired-fixed', 'permission-denied');
        const { errors } = await fc.getClientErrors();
        await settle();
        assert.deepEqual(errors.map((e) => e.id), ['open']);
    });

    // THE SWEEP'S CLOCK IS THE TOKEN SERVICE'S (whole-app check, 17 Nov 2026)
    // It took its cut-off from this device: three months fast, a record resolved ten days before went.
    // The cut-off is now when the admin's ID token was issued — the real wiring, through the real SDK
    // shape — and with nobody signed in there is no such time, and no sweep.
    test('a device three months fast deletes only what the ID token\'s issue time says has expired', async (t) => {
        seedError('recent-fixed',  { resolved: true, ageMs: 20 * DAY,  resolvedAgoMs: 10 * DAY });
        seedError('expired-fixed', { resolved: true, ageMs: 200 * DAY, resolvedAgoMs: 91 * DAY });
        state.tokenIssuedAt = Date.now();
        signIn();
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 92 * DAY });
        await fc.getClientErrors();
        await settle();
        assert.deepEqual(state.ops.filter((o) => o.op === 'delete').map((o) => o.path), ['clientErrors/expired-fixed']);
    });

    test('signed out, there is no server time to sweep by, and nothing is deleted', async () => {
        seedError('expired-fixed', { resolved: true, ageMs: 200 * DAY, resolvedAgoMs: 91 * DAY });
        await fc.getClientErrors();
        await settle();
        assert.deepEqual(state.ops.filter((o) => o.op === 'delete'), []);
    });
});

describe('the App Speed read', () => {
    const now = new Date();
    const key = (bucket, metric = 'ready', page = 'calendar') =>
        perfSampleKey({ version: '24.26', page, metric, bucket, mode: 'pwa', device: '4g' });

    test('it reads THIS month and LAST month, each from its own document', async () => {
        state.docs.set(`analytics/perf_${monthKey(now)}`,     { samples: { [key('lt500ms')]: 3, [key('over8s')]: 1 } });
        state.docs.set(`analytics/perf_${prevMonthKey(now)}`, { samples: { [key('1-3s')]: 2 } });
        const { thisMonth, lastMonth } = await fc.getPerfStats();
        assert.equal(thisMonth.month, monthKey(now));
        assert.equal(lastMonth.month, prevMonthKey(now));
        assert.equal(thisMonth.ready.total, 4);
        assert.deepEqual([thisMonth.ready.overall.quick, thisMonth.ready.overall.slow], [3, 1]);
        assert.equal(lastMonth.ready.total, 2, 'last month is last month\'s samples, not this month\'s again');
    });

    test('each journey is its own metric — a sign-in sample is never counted as a page load', async () => {
        state.docs.set(`analytics/perf_${monthKey(now)}`, { samples: {
            [key('lt500ms', 'loginTotal')]: 5, [key('3-8s', 'fcp')]: 2, [key('1-3s', 'domReady')]: 7, [key('over8s', 'ready')]: 1,
        } });
        const { thisMonth } = await fc.getPerfStats();
        assert.deepEqual([thisMonth.login.total, thisMonth.fcp.total, thisMonth.pages.total, thisMonth.ready.total], [5, 2, 7, 1]);
        assert.equal(Object.keys(thisMonth.samples).length, 4, 'the raw map is carried through for the breakdown');
    });

    test('a month with no document is an empty window, not an error', async () => {
        const { thisMonth, lastMonth } = await fc.getPerfStats();
        assert.equal(thisMonth.ready.total, 0);
        assert.equal(lastMonth.pages.total, 0);
        assert.deepEqual(thisMonth.samples, {});
    });
});

describe('the Usage read', () => {
    const now = new Date();
    const daysAgo = (n) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));

    test('page counts are this month\'s and last month\'s, busiest first', async () => {
        state.docs.set(`analytics/pv_${monthKey(now)}`,     { counts: { admin: 3, calendar: 40, paycalc: 12 } });
        state.docs.set(`analytics/pv_${prevMonthKey(now)}`, { counts: { calendar: 9 } });
        const u = await fc.getUsageStats();
        assert.deepEqual(u.pageCounts.map((r) => r.page), ['calendar', 'paycalc', 'admin']);
        assert.deepEqual(u.prevPageCounts, [{ page: 'calendar', count: 9 }]);
    });

    test('accounts this month and in the last 30 days come from the right buckets', async () => {
        state.docs.set('analytics/activeAccounts', {
            months: { [monthKey(now)]: 21, [prevMonthKey(now)]: 30 },
            daily:  { [daysAgo(0)]: 4, [daysAgo(10)]: 5, [daysAgo(40)]: 99 },   // 40 days ago is outside the window
        });
        const u = await fc.getUsageStats();
        assert.equal(u.accountsThisMonth, 21);
        assert.equal(u.accountsLast30, 9);
    });

    test('the daily prune removes stale keys by FieldPath — a dotted path would break the whole card', async () => {
        // A day key like 2026-08-01 is an INVALID dotted field path; the real SDK throws synchronously
        // on `daily.2026-08-01` and the Usage card goes blank. So the delete must name its segments.
        signIn();   // the admin: the prune's clock is their ID token's issue time
        state.docs.set('analytics/activeAccounts', { months: {}, daily: { [daysAgo(1)]: 2, [daysAgo(60)]: 7 } });
        await fc.getUsageStats();
        await settle();
        const prunes = state.ops.filter((o) => o.op === 'update' && o.path === 'analytics/activeAccounts');
        assert.deepEqual(prunes.map((o) => o.segments), [['daily', daysAgo(60)]]);
        assert.equal(prunes[0].value?.__fake, 'deleteField');
        assert.equal(state.docs.get('analytics/activeAccounts').daily[daysAgo(1)], 2, 'a recent day is kept');
    });

    test('a device six weeks fast prunes by the ID token\'s issue time, and keeps the live window', async (t) => {
        state.docs.set('analytics/activeAccounts', { months: {}, daily: { [daysAgo(1)]: 2, [daysAgo(60)]: 7 } });
        state.tokenIssuedAt = Date.now();
        signIn();
        t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 42 * DAY });
        await fc.getUsageStats();
        await settle();
        const pruned = state.ops.filter((o) => o.op === 'update').map((o) => o.segments[1]);
        assert.deepEqual(pruned, [daysAgo(60)]);
    });

    test('nothing recorded yet is the empty picture, not an error', async () => {
        const u = await fc.getUsageStats();
        assert.deepEqual([u.pageCounts, u.accountsThisMonth, u.accountsLast30], [[], 0, 0]);
    });

    test('a failed prune never breaks the read', async () => {
        signIn();   // signed out there is no prune at all, and its failure could not be reached
        state.docs.set('analytics/activeAccounts', { months: { [monthKey(now)]: 3 }, daily: { [daysAgo(60)]: 1 } });
        state.failNext.set('analytics/activeAccounts', 'permission-denied');   // the prune's write
        const u = await fc.getUsageStats();
        await settle();
        assert.equal(u.accountsThisMonth, 3);
    });
});

// A READ THE OFFLINE CACHE ANSWERED IS A FAILED LOAD (settings-ops-1, Nov 2026). Offline, the SDK does
// not fail these reads: it answers from this device's cache, as of whenever it last heard — an empty
// reset queue included. Operations painted that as the server's answer: "✓ No outstanding requests"
// beside a member who was locked out, and "0/51" on a device that had never held the table. Each read
// now rejects with `unavailable`, the SDK's own offline code, so every card's "Couldn't load … Try
// again" path answers instead. The cards themselves are driven in e2e/operations.spec.js.

/** The SDK's own code for "the client is offline" — what an uncached read already rejects with. */
const offline = (/** @type {any} */ e) => e?.code === 'unavailable';

describe('a read the offline cache answered is a failed load (settings-ops-1)', () => {
    const REQUEST = { requestedAt: fakeTimestamp(5), count: 1, provisioned: true };
    const EMAIL = 'a@chilternrailways.co.uk';

    test('an EMPTY reset queue from the cache is not "no outstanding requests"', async () => {
        // The case the card is worst at: a request that arrived after this device last heard.
        state.fromCache = true;
        await assert.rejects(fc.getResetRequests(), offline);
    });

    test('nor is a request the cache still holds presented as current', async () => {
        state.docs.set(`resetRequests/${MEMBER}`, REQUEST);
        state.fromCache = true;
        await assert.rejects(fc.getResetRequests(), offline);
    });

    test('Account status refuses both of its reads — the work emails and the password stamps', async () => {
        state.docs.set(`staffContact/${MEMBER}`, { memberName: MEMBER, workEmail: EMAIL });
        state.docs.set(`passwordStatus/${MEMBER}`, { passwordSetAt: fakeTimestamp(5) });
        state.fromCache = true;
        await assert.rejects(fc.getAllStaffContacts(), offline);
        await assert.rejects(fc.getAllPasswordStatus(), offline);
    });

    test('the forced password overlay\'s status read refuses the cache — Settings\' chip still reads it', async () => {
        // The overlay BLOCKS on this answer, and the cached copy can say "surname" after the member chose
        // their own password on another device (password-force.js asks with refuseCached).
        state.docs.set(`passwordStatus/${MEMBER}`, {});
        state.fromCache = true;
        await assert.rejects(fc.getPasswordStatus(MEMBER, { refuseCached: true }), offline);
        assert.deepEqual(await fc.getPasswordStatus(MEMBER), {}, 'the chip only paints: it keeps the copy');
        state.fromCache = false;
        assert.deepEqual(await fc.getPasswordStatus(MEMBER, { refuseCached: true }), {}, 'online it answers');
    });

    test('online, the same three reads answer exactly as before', async () => {
        state.docs.set(`resetRequests/${MEMBER}`, REQUEST);
        state.docs.set(`staffContact/${MEMBER}`, { memberName: MEMBER, workEmail: EMAIL });
        state.docs.set(`passwordStatus/${MEMBER}`, { passwordSetAt: fakeTimestamp(5) });
        assert.deepEqual((await fc.getResetRequests()).map((r) => r.memberName), [MEMBER]);
        assert.deepEqual((await fc.getAllStaffContacts()).map((c) => c.workEmail), [EMAIL]);
        assert.deepEqual((await fc.getAllPasswordStatus()).map((s) => s.memberName), [MEMBER]);
    });

    test('the claim-retry passes it straight through — not retried as a stale claim, not reworded', async () => {
        // Operations reads through withClaimRetry. A retry would spend a forced token refresh on a
        // device that is offline, and a changed code would cost the card its failed-load path.
        signIn();
        state.fromCache = true;
        await assert.rejects(fc.withClaimRetry(fc.getResetRequests), (e) => offline(e) && /offline cache/.test(e.message));
        assert.equal(state.reads.filter((r) => r.col === 'resetRequests').length, 1, 'read once');
        assert.deepEqual(state.authOps.filter((o) => o.op === 'getIdToken'), [], 'no token refresh');
    });

    test('the Error Log, App Speed and Usage refuse it through the real wiring, and prune nothing from it', async () => {
        // Every document is SEEDED: offline, a document the cache lacks already rejects, so only a
        // cached one can show whether the reader looks at where its answer came from.
        const now = new Date();
        seedError('open', { ageMs: DAY });
        seedError('expired-fixed', { resolved: true, ageMs: 200 * DAY, resolvedAgoMs: 91 * DAY });
        for (const m of [monthKey(now), prevMonthKey(now)]) {
            state.docs.set(`analytics/perf_${m}`, { samples: {} });
            state.docs.set(`analytics/pv_${m}`, { counts: { calendar: 4 } });
        }
        state.docs.set('analytics/activeAccounts', { months: {}, daily: { '2020-01-01': 3 } });
        state.fromCache = true;
        await assert.rejects(fc.getClientErrors(), offline);
        await assert.rejects(fc.getPerfStats(), offline);
        await assert.rejects(fc.getUsageStats(), offline);
        await settle();
        assert.deepEqual(state.ops, [], 'no delete and no prune decided on the cache\'s copy');
    });
});

// AUTH IS INITIALISED WITHOUT THE POPUP/REDIRECT RESOLVER (Oct 2026 production review)
// `getAuth()` installs that resolver, and on mobile, Safari and iOS the SDK initialises it proactively and
// AWAITS it before restoring the signed-in user: Google's `apis.google.com` script plus a hidden
// `firebaseapp.com` iframe on the critical path of every iPhone launch, for a sign-in method this app has
// never used. Nothing on screen would notice it coming back — the app works, only slower on exactly the
// phones staff use — so it is pinned here, by what the module asked the SDK for (once a source check).
describe('Auth is initialised with initializeAuth — never getAuth, never a popup resolver', () => {
    test('one initializeAuth on the app, with getAuth\'s own persistence order and nothing else', () => {
        assert.ok(state.authInits.length >= 1, 'firebase-client.js initialised no Auth at all');
        for (const init of state.authInits) {
            assert.equal(init.fn, 'initializeAuth', 'getAuth() brings back the popup resolver and its iPhone boot cost');
            assert.equal(init.app?.config?.projectId, 'myb-roster', 'Auth is initialised on the app firebase-client.js created');
            assert.deepEqual(Object.keys(init.deps ?? {}), ['persistence'],
                'only the persistence list is passed — a popupRedirectResolver is the cost this avoids');
            assert.deepEqual(init.deps.persistence.map((/** @type {{type: string}} */ p) => p.type), ['indexeddb', 'local', 'session'],
                'getAuth\'s own persistence order, so a restore behaves exactly as it did under getAuth');
        }
    });
});

// A RESTORED MEMBER IS KEPT ON THIS DEVICE (sign-in check, 11 Nov 2026)
// `authBootstrap` migrates whoever this browser restored onto the member chain (IndexedDB first). Until
// the staff PIN's cleanup release (27 Nov 2026) a restored PIN account was kept to the tab instead; that
// branch went with the account. A fresh copy of the module boots against the user, because the copy the
// file imported booted with nobody signed in.
describe('authBootstrap — a restored member is kept on this device', () => {
    const persistenceCalls = () => state.authOps.filter((o) => o.op === 'setPersistence').map((o) => o.type);

    test('a member is kept on this device', async () => {
        signIn();
        const boot = await (await import('../firebase-client.js?boot-member')).authBootstrap;
        assert.equal(boot.persistence, 'indexeddb');
        assert.equal(boot.user, state.currentUser, 'and the restored user is handed on, not re-asked');
        assert.deepEqual(persistenceCalls(), ['indexeddb']);
    });

    test('the boot restore stops listening once it has its answer (mutation audit, Dec 2026)', async () => {
        // The ONE boot subscription answers one question. Left attached, it is called on every later sign-in
        // and sign-out for the life of the page with nobody waiting on it; its detach had no test.
        signIn();
        assert.equal(state.authListeners.size, 0, 'premise: nothing listening before the boot');
        await (await import('../firebase-client.js?boot-detach')).authBootstrap;
        assert.equal(state.authListeners.size, 0, 'the boot restore left its auth-state listener attached');
    });
});

// THE RESET PROBE THAT COULD NOT ASK SAYS "UNKNOWN", NEVER "NEVER RESET" (sign-in check)
// 0 means "never reset", which lets a silent sign-in go ahead on the surname default; null means it
// could not be confirmed, and the caller withholds that (AUTH_AND_SESSIONS 23). The catch answering 0
// survived fourteen suites — a phone that lost the network mid-probe would have been let back in.
describe('probeResetAtMs — every way the probe ends', () => {
    const EMAIL = 'l.spexample@myb-roster.local';
    const json = (status, body) => new Response(JSON.stringify(body), { status });
    const replies = (...rs) => { fetchReply = () => { const r = rs.shift(); if (r instanceof Error) throw r; return r; }; };

    test('a network failure is unknown', async () => {
        replies(new TypeError('Failed to fetch'));
        assert.equal(await fc.probeResetAtMs(EMAIL, 'spexample', MEMBER, 2_000), null);
    });
    test('a failure on the second request is unknown too', async () => {
        replies(json(200, { idToken: 'rest-token' }), new TypeError('Failed to fetch'));
        assert.equal(await fc.probeResetAtMs(EMAIL, 'spexample', MEMBER, 2_000), null);
    });
    test('a request nobody answers is unknown once its time is up, whichever of the two it is', async () => {
        for (const first of [[], [json(200, { idToken: 'rest-token' })]]) {
            const left = [...first], asked = fetches.length;
            fetchReply = () => left.shift() ?? /** @type {any} */ (new Promise((_, no) => { fetches.at(-1)?.init.signal.addEventListener('abort', () => no(new DOMException('', 'AbortError'))); }));
            const answer = await Promise.race([fc.probeResetAtMs(EMAIL, 'spexample', MEMBER, 40), new Promise(r => { setTimeout(() => r('still waiting'), 3_000).unref?.(); })]);
            assert.equal(answer, null);
            assert.equal(fetches.length - asked, first.length + 1, 'premise: the request that hung was made');
        }
    });
    test('a rejected password, and a throttle, are named as such', async () => {
        replies(json(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } }));
        assert.equal(await fc.probeResetAtMs(EMAIL, 'spexample', MEMBER, 2_000), 'credential');
        replies(json(400, { error: { message: 'TOO_MANY_ATTEMPTS_TRY_LATER' } }));
        assert.equal(await fc.probeResetAtMs(EMAIL, 'spexample', MEMBER, 2_000), 'throttled');
    });
    test('a member never reset is 0, and a reset is its time — read with the probe\'s own token', async () => {
        replies(json(200, { idToken: 'rest-token' }), json(404, {}));
        assert.equal(await fc.probeResetAtMs(EMAIL, 'spexample', MEMBER, 2_000), 0);
        replies(json(200, { idToken: 'rest-token' }), json(200, { fields: { resetAt: { timestampValue: '2026-11-01T09:00:00Z' } } }));
        assert.equal(await fc.probeResetAtMs(EMAIL, 'spexample', MEMBER, 2_000), Date.parse('2026-11-01T09:00:00Z'));
        assert.equal(fetches.at(-1).init.headers.Authorization, 'Bearer rest-token');
        assert.match(fetches.at(-1).url, /passwordStatus\/L\.%20Spexample$/);
    });
});

// a checked write first waits for this device's own queued writes (v25.95)
// The rule (bounded, a rejection passed on) is ownWritesSent in claim-retry.js, tested there. What is
// tested HERE is the wiring: that the export asks the SDK about the app's own Firestore — a wait
// pointed at another instance would answer "nothing queued" at once, and every check would run
// exactly as it did before the fix, green.
describe('whenOwnWritesSent — the whole-queue wait (the e2e suite\'s drain check; a checked save asks whenOwnWritesSentFor)', () => {
    const waits = () => state.ops.filter((o) => o.op === 'waitForPendingWrites');

    test('nothing queued: true at once, asked about the app\'s own Firestore', async () => {
        assert.equal(await fc.whenOwnWritesSent(50), true);
        assert.equal(waits().length, 1);
        assert.equal(waits()[0].db, fc.db);
    });
    test('a queue that drains in time: true', async () => {
        /** @type {() => void} */ let send = () => {};
        state.pendingWrites = new Promise((r) => { send = () => r(undefined); });
        const answer = fc.whenOwnWritesSent(2_000);
        setTimeout(send, 10);
        assert.equal(await answer, true);
    });
    test('a queue that does not drain in time: false — the caller answers as offline', async () => {
        state.pendingWrites = new Promise(() => {});
        const started = Date.now();
        assert.equal(await fc.whenOwnWritesSent(20), false);
        assert.ok(Date.now() - started < 1_000, 'the limit it was given was not the one it kept');
    });
    test('every wait says how it went, for the slow-save diagnostic (22 Nov 2026)', async () => {
        // Each wait is announced to the slow-save diagnostic's listeners: a wiring that passed its own
        // `onSettled` (or none at all) would leave the line silent.
        const { watchOwnWritesWaits } = await import('../claim-retry.js');
        /** @type {any[]} */ const heard = [];
        const stop = watchOwnWritesWaits((w) => heard.push(w));
        try {
            state.pendingWrites = undefined;
            assert.equal(await fc.whenOwnWritesSent(50), true);
            state.pendingWrites = new Promise(() => {});
            assert.equal(await fc.whenOwnWritesSent(20), false);
        } finally { stop(); }
        assert.deepEqual(heard.map((w) => w.outcome), ['drained', 'ran out']);
        assert.ok(heard.every((w) => typeof w.ms === 'number' && w.ms >= 0));
    });
});

// online, the records the save touches are asked first (27 Nov 2026)
// The rule is claim-retry.js's (ownWritesSentFor, tested there). The WIRING is tested here: that the
// export reads the records from THIS Firestore's CACHE (a server read would wait on the network the
// check exists to avoid waiting on), asks the same SDK wait as `whenOwnWritesSent` when one is still
// queued, and hands the device's own online state through.
describe('whenOwnWritesSentFor — the records from this device\'s cache, then the wait only if one is queued', () => {
    const waits = () => state.ops.filter((o) => o.op === 'waitForPendingWrites');
    /** Run `fn` with the browser saying it is offline (Node's navigator has no onLine of its own). */
    const whileOffline = async (/** @type {() => Promise<void>} */ fn) => {
        Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
        try { await fn(); } finally { delete (/** @type {any} */ (globalThis.navigator)).onLine; }
    };
    test('online, the records clear → true at once, each record asked from the cache, and the SDK wait never started', async () => {
        state.pendingWrites = new Promise(() => {});   // another account's leftover: it would never drain
        state.docs.set('overrides/a', { memberName: 'G. Miller' });
        assert.equal(await fc.whenOwnWritesSentFor([fc.doc(fc.db, 'overrides', 'a'), fc.doc(fc.db, 'overrides', 'b')], 60_000), true);
        assert.deepEqual([...state.cacheReads].sort(), ['overrides/a', 'overrides/b']);
        assert.equal(waits().length, 0);
    });
    test('online, one still this account\'s to send → the app\'s own wait; it runs out → false', async () => {
        state.pendingWrites = new Promise(() => {});
        state.docs.set('overrides/a', { memberName: 'G. Miller' });
        state.queued.add('overrides/a');
        assert.equal(await fc.whenOwnWritesSentFor([fc.doc(fc.db, 'overrides', 'a')], 20), false);
        assert.equal(waits().length, 1);
        assert.equal(waits()[0].db, fc.db);
    });
    test('offline, nothing queued: true from the app\'s own wait, and no record read', async () => {
        await whileOffline(async () => {
            assert.equal(await fc.whenOwnWritesSentFor([fc.doc(fc.db, 'overrides', 'a')], 50), true);
        });
        assert.equal(waits().length, 1);
        assert.deepEqual(state.cacheReads, []);
    });
});

// the writers stay inside the rules' field lists
// `npm run test:rules` runs the real writers of some collections against the emulator; these three
// write through firebase-client.js, which the emulator suite does not load. So the payload each REAL
// writer hands the SDK is checked here against every `hasOnly([...])` its collection's rules block
// states: a field added to the writer and not to the rule is refused on every save, and nothing else
// would say so before a member met it.
describe('every field a writer sends is one its collection\'s rules allow (hasOnly)', async () => {
    const { readFileSync } = await import('node:fs');
    const RULES = readFileSync(new URL('./firestore.rules', REPO_ROOT_URL), 'utf8');
    /** The hasOnly lists in one collection's match block, by what they constrain. @param {string} col */
    const allowed = (col) => {
        const at = RULES.indexOf(`match /${col}/{`);
        assert.ok(at >= 0, `no rules block for ${col}`);
        const next = RULES.indexOf('\n    match /', at + 1);
        const block = RULES.slice(at, next < 0 ? undefined : next);
        const lists = (re) => [...block.matchAll(re)].map(m => [...m[1].matchAll(/'([^']+)'/g)].map(q => q[1]));
        return {
            top: lists(/request\.resource\.data\.(?:keys\(\)|diff\(resource\.data\)\.affectedKeys\(\))\.hasOnly\(\[([^\]]*)\]\)/g),
            nested: (/** @type {string} */ field) => lists(new RegExp(`request\\.resource\\.data\\.${field}\\.keys\\(\\)\\.hasOnly\\(\\[([^\\]]*)\\]\\)`, 'g')),
        };
    };
    /** @param {string} col @param {string[]} sent @param {string[][]} lists */
    const within = (col, sent, lists) => {
        assert.ok(lists.length, `${col}: no hasOnly list was read from firestore.rules`);
        for (const list of lists) {
            assert.deepEqual(sent.filter(k => !list.includes(k)), [], `${col}: the writer sends fields its rule refuses (allowed: ${list})`);
        }
    };

    test('staffContact — saveStaffContact', async () => {
        signIn();
        await fc.saveStaffContact(MEMBER, 'a@chilternrailways.co.uk');
        const [w] = writes('staffContact/');
        within('staffContact', Object.keys(w.data), allowed('staffContact').top);
    });
    test('passwordStatus — savePasswordSetAt, on create and on update', async () => {
        signIn();
        await fc.savePasswordSetAt(MEMBER);
        const [w] = writes('passwordStatus/');
        within('passwordStatus', Object.keys(w.data), allowed('passwordStatus').top);
        assert.equal(allowed('passwordStatus').top.length, 2, 'both the create list and the update\'s affectedKeys were read');
    });
    test('pushSubscriptions — savePushSubscription, its keys map included', async () => {
        signIn({ uid: 'uid_spexample' });
        await fc.savePushSubscription(subscription('https://push.example/abc'));
        const [w] = writes('pushSubscriptions/');
        const rules = allowed('pushSubscriptions');
        within('pushSubscriptions', Object.keys(w.data), rules.top);
        within('pushSubscriptions.keys', Object.keys(w.data.keys), rules.nested('keys'));
    });
});

// @lane unit
/**
 * Unit tests for the login-overlay.js sign-in CORE: runNamedSignIn().
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/login-overlay.test.mjs
 *
 * WHY THIS EXISTS: the suite covered session helpers and overlay presence, but NOT the sign-in
 * click path — which is exactly where the v14.72–75 login-freeze regressions lived (local session
 * saved before auth completed; no timeout on the auth step). See AUTH_AND_SESSIONS.md → "The login freeze".
 *
 * The logic under test (runNamedSignIn) is DOM-free and takes ALL its dependencies as arguments, so
 * most tests drive it directly with recording stubs — no fake DOM, no real Firebase. One block
 * drives it through `signInDeps`, the wiring the card's submit uses, against the REAL
 * session.js: so session.js is not mocked here, firebase-client.js (→ the CDN SDK) is, along with
 * the browser-only modules the card imports (overlay.js, the picker, the perf reporter) and ls.js.
 *
 * Mostly NOT covered here (deliberate): the DOM wiring of attempt() itself (reading form values, button
 * text, the lockout, the in-place vs reload onSuccess) is exercised by the Playwright suite
 * (e2e/auth.spec.js). The exception is the last block, which mounts the real card — its own markup
 * (login-markup.js), in a real DOM (test/fake-dom.mjs) — for what a browser test cannot time reliably: a
 * change of person WHILE a sign-in is in flight. Because the DOM is real, an id the code reads that the
 * markup no longer has fails here too, not only in Playwright. The load-bearing contract — "commit the
 * local session ONLY after auth genuinely resolves, time-boxed" — lives entirely in runNamedSignIn and is
 * fully exercised below.
 */
import { test, describe, beforeEach, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

// A fake of the Firebase SDK behind firebase-client.js — just what session.js calls on a TYPED
// sign-in. Each control is a code the SDK call rejects with, or 'ok'.
const realIdentity = await import('../auth-identity.js');
const fakeAuth = { currentUser: /** @type {any} */ (null) };
let signInCode  = 'ok';
let signOutCode = 'ok';
/** When set, every typed sign-in waits on it — how the card's block holds an attempt IN FLIGHT. @type {Promise<void>|null} */
let signInGate = null;
/** When set, every sign-out waits on it. @type {Promise<void>|null} */
let signOutGate = null;
/** One step per typed sign-in, in order, each answering when its gate opens — two attempts in flight, answering in
 *  the order a test chooses. A call with no step left falls back to `signInGate` and `signInCode`.
 *  @type {Array<{ gate: Promise<void>, code: string }>} */
let signInScript = [];
/** The server's record of the sign-in the fake hands back (`metadata.lastSignInTime`), or none. @type {string|undefined} */
let serverSignInTime;
/** Runs the instant the fake signs somebody in — where the real SDK tells every `onAuthStateChanged`
 *  listener, BEFORE the sign-in call returns to its caller. The Calendar's late-identity watcher and
 *  page-session's late-identity hold act right there. @type {(() => void)|null} */
let onAnnounce = null;
mock.module('../firebase-client.js', { namedExports: {
    auth:                       fakeAuth,
    authReady:                  Promise.resolve('indexeddb'),
    currentUserAfterBoot:       async () => fakeAuth.currentUser,
    nameToEmail:                realIdentity.nameToEmail,
    normaliseSurname:           realIdentity.normaliseSurname,
    signInWithEmailAndPassword: async (/** @type {any} */ _auth, /** @type {string} */ email) => {
        const step = signInScript.shift();
        if (step) await step.gate;
        else if (signInGate) await signInGate;
        const code = step ? step.code : signInCode;
        if (code !== 'ok') throw Object.assign(new Error(code), { code });
        fakeAuth.currentUser = { uid: 'u-member', isAnonymous: false, email, getIdToken: async () => 't',
            ...(serverSignInTime ? { metadata: { lastSignInTime: serverSignInTime } } : {}) };
        onAnnounce?.();
    },
    signOut: async () => {
        if (signOutGate) await signOutGate;
        if (signOutCode !== 'ok') throw Object.assign(new Error(signOutCode), { code: signOutCode });
        fakeAuth.currentUser = null;
    },
    probeResetAtMs:             async () => 0,
    // password-force.js's; nothing here opens that overlay.
    getPasswordStatus:          async () => null,
    changeOwnPassword:          async () => ({ stamp: Promise.resolve(true) }),
    reauthenticateWithPassword: async () => {},
} });
// A RECORDER: a failure that clears ANOTHER member's session releases this device's push record (audit A1).
let releases = 0;
mock.module('../notif.js', { namedExports: { releaseDevicePush: async () => { releases++; } } });
const { store } = installMemoryStorage();
let unlocks = 0;   // scroll-lock releases — see dismissLoginOverlay below
mock.module('../overlay.js', { namedExports: { holdPageBehind: () => () => {}, lockBodyScroll: () => {}, unlockBodyScroll: () => { unlocks++; }, trapFocus: () => {}, createLightbox: () => ({ open() {}, close() {} }) } });
// The sign-in pickers go through the app's own sheet (v23.49). Its own behaviour is covered by
// select-sheet.test.mjs (the rules), the parity suite (the wiring) and e2e/auth.spec.js (a real click
// on a real row, which is the only place the z-index defect this shipped with could ever have been
// seen), so here it is a stand-in: a trigger button beside each select, named `<id>Trigger` as the real one is,
// whose repaint copies `disabled` across — the one property of the real paint the card's block below reads.
mock.module('../select-sheet.js', { namedExports: { enhanceSelect: (/** @type {HTMLSelectElement} */ select) => {
    const t = select.ownerDocument.createElement('button');
    t.type = 'button';
    t.id = `${select.id}Trigger`;
    select.parentNode?.insertBefore(t, select.nextSibling);
    const paint = () => { t.disabled = select.disabled; };
    paint();
    return paint;
} } });
mock.module('../perf-reporter.js', { namedExports: { markLoginStart: () => {}, clearLoginStart: () => {}, recordPageLatency: () => {}, markAwaitingInput: () => {}, whenPageDrawn: (/** @type {() => void} */ fn) => fn() } });

const { runNamedSignIn, signInDeps, isAboutLinkAllowed, dismissLoginOverlay, resetRequestFailureLine, initLoginOverlay } = await import('../login-overlay.js');
const { PW_FORCE_PENDING_PREFIX } = await import('../storage-keys.js');
const { getMembersForGrade, CONFIG, teamMembers } = await import('../roster-data.js');
const { inventedRow, serveInventedRows } = await import('../test-fixtures/invented-members.mjs');

// The card's DOM-free rules live in login-core.js (Nov 2026) and are re-exported here: the SAME
// functions, so every test below that reaches them through login-overlay.js tests the real ones.
test('login-core.js\'s three rules are what login-overlay.js exports', async () => {
    const core = await import('../login-core.js');
    assert.equal(runNamedSignIn, core.runNamedSignIn);
    assert.equal(isAboutLinkAllowed, core.isAboutLinkAllowed);
    assert.equal(resetRequestFailureLine, core.resetRequestFailureLine);
});

/** Build a deps object with call-recording session helpers and sensible defaults. */
function makeDeps(over = {}) {
    const calls = { save: 0, clear: 0 };
    const deps = {
        ensureNamedSession: async () => true,
        saveSession:        () => { calls.save++; return true; },
        clearSession:       () => { calls.clear++; },
        getAuthError:       () => null,
        isTransient:        () => false,
        timeoutMs:          8000,
        ...over,
    };
    return { deps, calls };
}

describe('runNamedSignIn — local session committed ONLY after auth resolves', () => {
    test('success (named resolves true) → saves session, ok:true, never clears', async () => {
        const { deps, calls } = makeDeps({ ensureNamedSession: async () => true });
        const r = await runNamedSignIn(deps);
        assert.deepEqual(r, { ok: true });
        assert.equal(calls.save, 1);
        assert.equal(calls.clear, 0);
    });

    test('named false + a CREDENTIAL rejection → NO save, clears, ok:false, kind:credential + credential message', async () => {
        const { deps, calls } = makeDeps({ ensureNamedSession: async () => false, getAuthError: () => 'auth/invalid-credential' });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(r.kind, 'credential', 'a definitive failure drives the client lockout');
        // Covers both a forgotten password AND a never-provisioned account (auth/user-not-found) —
        // so it points at "the admin" without promising a reset an unset-up account can't use.
        assert.match(/** @type {string} */ (r.error), /Password not recognised.*ask the admin/);
        assert.equal(calls.save, 0);
        assert.equal(calls.clear, 1);
    });

    test('named false with NO error code is not called a wrong password (sessions-2)', async () => {
        // A typed attempt overtaken by a newer one ends with whatever code that one recorded, or none.
        // Nothing says the password was wrong, so nothing may count it towards the lockout.
        const { deps, calls } = makeDeps({ ensureNamedSession: async () => false, getAuthError: () => undefined });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(r.kind, 'other');
        assert.doesNotMatch(/** @type {string} */ (r.error), /password/i);
        assert.equal(calls.save, 0);
        assert.equal(calls.clear, 1, 'a failure still never leaves somebody else\'s session behind');
    });

    test('named false + too-many-requests → kind:ratelimit, distinct message, NOT credential', async () => {
        const { deps } = makeDeps({
            ensureNamedSession: async () => false,
            getAuthError: () => 'auth/too-many-requests',
            isTransient: () => true,
        });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(r.kind, 'ratelimit', 'must NOT count toward the wrong-password lockout');
        assert.match(/** @type {string} */ (r.error), /Too many attempts/);
    });

    test('named false + TRANSIENT error → connection message', async () => {
        const { deps } = makeDeps({
            ensureNamedSession: async () => false,
            getAuthError: () => 'network-request-failed',
            isTransient: () => true,
        });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(r.kind, 'transient');
        assert.match(/** @type {string} */ (r.error), /reach sign-in — check your connection/);
    });

    // session.js counts 'auth/previous-user-shed-failed' as transient (it keeps the 60-day session), but it is a
    // browser that could not sign the last account out, not a network fault: the card must not send somebody off to
    // check a connection that is fine. Test audit, Dec 2026: with the exception removed from login-core.js every
    // test here passed.
    test('named false + the last account could not be signed out → NOT the connection line, though the session calls it transient', async () => {
        const { isTransientAuthError } = await import('../session.js');
        assert.equal(isTransientAuthError('auth/previous-user-shed-failed'), true, 'premise: the session treats it as transient');
        const { deps } = makeDeps({
            ensureNamedSession: async () => false,
            getAuthError: () => 'auth/previous-user-shed-failed',
            isTransient: isTransientAuthError,
        });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(r.kind, 'other', 'not transient to the card, and never a wrong password');
        assert.doesNotMatch(/** @type {string} */ (r.error), /connection|password/i);
        assert.match(/** @type {string} */ (r.error), /Couldn’t sign you in\. Try again/);
    });

    test('auth TIMEOUT (never resolves) → NO save, clears, ok:false (the core freeze fix)', async () => {
        const { deps, calls } = makeDeps({ ensureNamedSession: () => new Promise(() => {}), timeoutMs: 30 });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(r.kind, 'timeout');
        assert.match(/** @type {string} */ (r.error), /complete sign-in — check your connection/);
        assert.equal(calls.save, 0, 'must NOT write a local session on timeout (no half-signed-in state)');
        assert.equal(calls.clear, 1);
    });

    test('a failure for the member whose session this device holds leaves that session alone (v24.56)', async () => {
        // The Calendar's come-back card: their 60-day session is live, their Firebase identity has
        // gone. A typo, or a timeout on weak signal, must not sign them out of the device.
        for (const over of [{ ensureNamedSession: async () => false }, { ensureNamedSession: () => new Promise(() => {}), timeoutMs: 30 }]) {
            const { deps, calls } = makeDeps({ ...over, keepsLocalSession: () => true });
            const r = await runNamedSignIn(deps);
            assert.equal(r.ok, false);
            assert.equal(calls.clear, 0, 'their own session survives a failed attempt');
        }
    });

    test('but a stored session for somebody ELSE is still cleared on a failed sign-in', async () => {
        const { deps, calls } = makeDeps({ ensureNamedSession: async () => false, keepsLocalSession: () => false });
        await runNamedSignIn(deps);
        assert.equal(calls.clear, 1);
    });

    test('auth THROWS → treated as not signed in: NO save, clears, ok:false', async () => {
        const { deps, calls } = makeDeps({ ensureNamedSession: async () => { throw new Error('auth blew up'); } });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(calls.save, 0);
        assert.equal(calls.clear, 1);
    });

    test('storage blocked (saveSession returns false) → clears, ok:false with storage message', async () => {
        // iOS Private Browsing: lsSet swallows the SecurityError, so saveSession's read-back returns
        // false. runNamedSignIn must fail cleanly (sign back out, explain) instead of returning ok:true
        // and handing off to onSuccess, which would loop back to the overlay (getSession() stays null).
        const { deps, calls } = makeDeps({ saveSession: () => { calls.save++; return false; } });
        const r = await runNamedSignIn(deps);
        assert.equal(r.ok, false);
        assert.equal(r.kind, 'storage');
        assert.match(/** @type {string} */ (r.error), /stop websites saving anything/i);
        assert.match(/** @type {string} */ (r.error), /Settings → Apps → Safari \(older iPhones: Settings → Safari\), turn off Block All Cookies/);
        assert.equal(calls.save, 1, 'save was attempted');
        assert.equal(calls.clear, 1, 'signed back out so no Firebase identity is stranded');
    });

    test('a timeout hands back the attempt itself, which still answers (external review, 23 Nov 2026)', async () => {
        /** @type {(v: boolean) => void} */ let answer = () => {};
        const { deps } = makeDeps({ ensureNamedSession: () => new Promise(res => { answer = res; }), timeoutMs: 20 });
        const r = await runNamedSignIn(deps);
        assert.equal(r.kind, 'timeout');
        assert.ok(r.late instanceof Promise, 'the card can still hear the answer');
        answer(true);
        assert.equal(await r.late, true);
    });

    test('a sign-in that THREW has nothing left to arrive: no `late`', async () => {
        const { deps } = makeDeps({ ensureNamedSession: async () => { throw new Error('auth blew up'); } });
        const r = await runNamedSignIn(deps);
        assert.equal(r.kind, 'timeout', 'said as before');
        assert.equal(r.late, undefined);
    });

    test('the app ends an attempt well after the 8 seconds a SAVED identity may take to be found', async () => {
        const { SIGN_IN_GIVE_UP_MS } = await import('../login-core.js');
        const { AUTH_RESTORE_TIMEOUT_MS } = await import('../silent-sign-in.js');
        assert.ok(SIGN_IN_GIVE_UP_MS >= 3 * AUTH_RESTORE_TIMEOUT_MS, `${SIGN_IN_GIVE_UP_MS} ms`);
    });

    test('while auth is still PENDING the session is not saved (the half-signed-in regression)', async () => {
        /** @type {(v: boolean) => void} */ let resolveAuth = () => {};
        const { deps, calls } = makeDeps({
            ensureNamedSession: () => new Promise(res => { resolveAuth = res; }),
            timeoutMs: 5000,
        });
        const p = runNamedSignIn(deps);
        await Promise.resolve();   // let microtasks run — auth has NOT resolved yet
        assert.equal(calls.save, 0, 'session must not be saved while auth is pending');
        resolveAuth(true);
        assert.deepEqual(await p, { ok: true });
        assert.equal(calls.save, 1);
    });
});

// WHAT THE CARD IS TOLD, FOR EACH WAY THE REAL SIGN-IN FAILS (sessions-2, Nov 2026)
// Through `signInDeps` — the dependencies the card's submit hands the core — and the REAL session.js,
// with only the SDK faked. Until then every failure that was neither a connection problem nor a rate
// limit came back as a wrong password: the card said "Password not recognised", counted it towards
// the 30-second lockout and, from the second, pushed the reset link — for a site missing from the
// API key's allowed referrers or a disabled account, neither of which a reset can fix. The browser suite checks what the card then DOES with each kind.
describe('signInDeps → runNamedSignIn: the real sign-in path, classified (sessions-2)', () => {
    beforeEach(() => { signInCode = 'ok'; signOutCode = 'ok'; fakeAuth.currentUser = null; store.clear(); });
    const attempt = () => runNamedSignIn(signInDeps('G. Miller', 'a-password-of-my-own-7'));

    test('a wrong password and an account that does not exist get ONE sentence, so the card never says which', async () => {
        /** @type {Set<string|undefined>} */ const said = new Set();
        for (const code of ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials']) {
            signInCode = code;
            const r = await attempt();
            assert.equal(r.kind, 'credential', code);
            said.add(r.error);
        }
        assert.equal(said.size, 1, 'one sentence for every credential rejection');
        assert.match(String([...said][0]), /^Password not recognised/);
    });

    test('a refusal no password could fix is NOT a wrong password — and it reads the same for every cause', async () => {
        /** @type {Set<string|undefined>} */ const said = new Set();
        for (const code of [
            'auth/requests-from-referer-http://localhost-are-blocked.',   // the site missing from the key's referrers
            'auth/user-disabled',
            'auth/operation-not-allowed',                                 // password sign-in switched off
            'auth/invalid-api-key',
        ]) {
            signInCode = code;
            const r = await attempt();
            assert.equal(r.ok, false, code);
            assert.equal(r.kind, 'other', `${code} must not count towards the lockout or push a reset`);
            said.add(r.error);
        }
        // The SAME sentence whether the account exists (disabled) or the request never reached any
        // account (the referrer block): the card names no account state.
        assert.equal(said.size, 1);
        const line = String([...said][0]);
        assert.doesNotMatch(line, /password/i, 'it must not send the member to fix their password');
        assert.doesNotMatch(line, /connection/i, 'nor to fix their signal');
        assert.match(line, /ask the admin/, 'an app or account matter → the admin (house wording rule)');
    });

    test('a rate limit and a dropped connection keep their own kinds on the real path', async () => {
        signInCode = 'auth/too-many-requests';
        assert.equal((await attempt()).kind, 'ratelimit');
        signInCode = 'auth/network-request-failed';   // retried twice by ensureNamedSession first
        assert.equal((await attempt()).kind, 'transient');
    });

    // AUTH_AND_SESSIONS 1, second half, through the wiring the card uses (audit F2): only the browser
    // suite caught `keepsLocalSession` reduced to `() => false`, which signs a returning member out of
    // their own device on one mistyped password or one timeout on weak signal.
    const holdSession = (/** @type {string} */ name) => store.set('myb_admin_session', JSON.stringify({ name, ver: 2, expiry: Date.now() + 86_400_000 }));
    test('a failed sign-in by the member whose session this device holds leaves that session alone', async () => {
        holdSession('G. Miller');
        signInCode = 'auth/invalid-credential';
        assert.equal((await attempt()).kind, 'credential', 'premise: the sign-in failed');
        assert.equal(JSON.parse(store.get('myb_admin_session') ?? 'null')?.name, 'G. Miller', 'their own session was cleared by a typo');
    });

    // …and that member's push record goes with it (audit A1 — an end of a hold that released nothing).
    // The release is fire-and-forget behind a dynamic import (session.js), so each test here waits for
    // it — or long enough to know none came — rather than let it land in the next test's count.
    const releaseSettles = async (/** @type {number} */ want) => { for (let i = 0; i < 50 && releases < want; i++) await new Promise(r => setTimeout(r, 2)); };
    test('…but a failed sign-in by ANOTHER member clears the session this device held, and releases its push record', async () => {
        releases = 0;
        holdSession('S. Siexample');
        signInCode = 'auth/invalid-credential';
        assert.equal((await attempt()).kind, 'credential', 'premise: the sign-in failed');
        assert.equal(store.has('myb_admin_session'), false, 'somebody else\'s session survived a failed sign-in on their device');
        await releaseSettles(1);
        assert.equal(releases, 1, 'their targeted notices would go on arriving on a device they no longer hold');
    });

    test('…and releases nothing for the member\'s OWN session kept, nor where no session was held', async () => {
        for (const held of ['G. Miller', null]) {
            releases = 0;
            store.clear();
            if (held) holdSession(held);
            signInCode = 'auth/invalid-credential';
            await attempt();
            await releaseSettles(1);
            assert.equal(releases, 0, held ? 'the member\'s own hold did not end, so nothing is released' : 'nobody\'s hold ended');
        }
    });

    test('and a sign-in that works saves the session for the member named', async () => {
        const r = await attempt();
        assert.deepEqual(r, { ok: true });
        assert.equal(JSON.parse(store.get('myb_admin_session')).name, 'G. Miller');
    });

    // The session the card saves begins when the SERVER says this sign-in happened (audit A2): a phone
    // a day ahead stamped a start a day late, and a reset later that day then looked older than it.
    test('…and dates it by the server\'s record of this sign-in, not by a device clock a day ahead', async () => {
        const server = Math.floor((Date.now() - 86_400_000) / 1000) * 1000;
        serverSignInTime = new Date(server).toUTCString();
        try {
            assert.deepEqual(await attempt(), { ok: true });
        } finally { serverSignInTime = undefined; }
        const saved = JSON.parse(store.get('myb_admin_session') ?? 'null');
        assert.equal(saved.createdAt, server, 'the session was dated by the device clock');
    });
});

// THE SET-PASSWORD MARKER, HELD ACROSS OVERLAPPING ATTEMPTS (login-core.js)
// Asked of the two functions themselves: a member signed in by a late answer the card did NOT open on (it had moved
// to a colleague) has only this marker to be asked to choose a password by.
describe('holdPasswordMarker / releasePasswordMarker', () => {
    const NAME = 'Q. Examplar', KEY = PW_FORCE_PENDING_PREFIX + NAME, OWN = 'a-real-password-9';
    beforeEach(() => { store.clear(); });

    test('three attempts out at once: it stays until the LAST has answered no', async () => {
        const { holdPasswordMarker, releasePasswordMarker } = await import('../login-core.js');
        for (let i = 0; i < 3; i++) holdPasswordMarker(NAME, OWN);
        releasePasswordMarker(NAME, OWN, false);
        releasePasswordMarker(NAME, OWN, false);
        assert.equal(store.get(KEY), '1', 'taken while an attempt could still sign them in');
        releasePasswordMarker(NAME, OWN, false);
        assert.equal(store.get(KEY), undefined);
    });

    // THE SURNAME, TYPED, IS THE PROOF (28 Dec 2026): the record can say "own password" of an account back on its surname,
    // so the marker carries what was typed (password-force.js). The password itself is never stored.
    test('it says whether the surname was typed: any spelling the sign-in would take as one, and nothing else', async () => {
        const { holdPasswordMarker, releasePasswordMarker } = await import('../login-core.js');
        for (const [name, typed, says] of [[NAME, 'examplar', 'ask'], [NAME, ' Examplar ', 'ask'], [NAME, 'Examplar1!', 'ask'], [NAME, OWN, '1'],
            [NAME, 'examplars', '1'], ['Q. Wu', 'wu', 'ask'], ['Q. Wu', 'wuwuwu', 'ask'], ['Q. Wu', 'wuwu', '1']]) {
            holdPasswordMarker(name, typed);
            assert.equal(store.get(PW_FORCE_PENDING_PREFIX + name), says, `${name} typed "${typed}"`);
            releasePasswordMarker(name, typed, true);
            assert.equal(store.get(PW_FORCE_PENDING_PREFIX + name), says, `${name} signed in with "${typed}"`);
            store.clear();                          // consumed by the page that opened
            holdPasswordMarker(name, typed);
            releasePasswordMarker(name, typed, false);
            assert.equal(store.get(PW_FORCE_PENDING_PREFIX + name), undefined, 'the last sign-in\'s YES kept a later failure\'s marker');
        }
    });

    test('two attempts out: it says the one that signed them in, else the one still out — and what was there first comes back', async () => {
        const { holdPasswordMarker, releasePasswordMarker } = await import('../login-core.js');
        // Their own password, slow; then the surname, refused; then the first one lands.
        holdPasswordMarker(NAME, OWN);
        holdPasswordMarker(NAME, 'examplar');
        assert.equal(store.get(KEY), 'ask', 'premise: the newest attempt\'s');
        releasePasswordMarker(NAME, 'examplar', false);
        assert.equal(store.get(KEY), '1', 'a refused surname left somebody on their own password to be asked for another');
        releasePasswordMarker(NAME, OWN, true);
        assert.equal(store.get(KEY), '1');
        store.clear();
        // The surname, slow, lands while a second guess is still out, and that guess is then refused.
        holdPasswordMarker(NAME, 'examplar');
        holdPasswordMarker(NAME, OWN);
        releasePasswordMarker(NAME, 'examplar', true);
        assert.equal(store.get(KEY), 'ask', 'the surname signed them in, and the marker says otherwise');
        releasePasswordMarker(NAME, OWN, false);
        assert.equal(store.get(KEY), 'ask');
        // Another page's marker, not yet consumed: a wrong password typed here leaves it as it was.
        holdPasswordMarker(NAME, OWN);
        releasePasswordMarker(NAME, OWN, false);
        assert.equal(store.get(KEY), 'ask', 'another page\'s marker was changed by a failed attempt here');
        // Consumed while an attempt is out: never written back, or a later open is taken for a sign-in.
        holdPasswordMarker(NAME, 'examplar');
        store.clear();
        releasePasswordMarker(NAME, 'examplar', true);
        assert.equal(store.get(KEY), undefined, 'a marker a page had consumed came back');
    });
});

// TAKING THE CARD DOWN RELEASES ONLY THE LOCK IT TOOK (cal-data-9's lead, Nov 2026)
// The pages' start-up (page-start.js) calls dismissLoginOverlay on the authorised path, and the Calendar when a
// grant lands under its sign-in form (calendar-lock-cards.js). Only the MODAL card locks the page's scroll; the inline one (the
// Calendar's front door) never does, and releasing a lock for it releases somebody else's — the scroll
// lock is depth-counted, so a drawer or lightbox open over the page would lose its own.
describe('dismissLoginOverlay', () => {
    /** Serve `card` as #loginOverlay for the duration of `fn`. @param {any} card @param {() => void} fn */
    function withCard(card, fn) {
        const saved = /** @type {any} */ (globalThis).document;
        /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => (id === 'loginOverlay' ? card : null) };
        try { fn(); } finally { /** @type {any} */ (globalThis).document = saved; }
    }
    /** @param {boolean} inline */
    const card = (inline) => {
        const c = { removed: false, remove() { c.removed = true; },
            classList: { contains: (/** @type {string} */ cls) => inline && cls === 'login-overlay--inline' } };
        return c;
    };

    test('a modal card is removed and its scroll lock released', () => {
        unlocks = 0;
        const c = card(false);
        withCard(c, dismissLoginOverlay);
        assert.equal(c.removed, true);
        assert.equal(unlocks, 1);
    });

    test('an inline card is removed and NOTHING is released — it never locked the page', () => {
        unlocks = 0;
        const c = card(true);
        withCard(c, dismissLoginOverlay);
        assert.equal(c.removed, true);
        assert.equal(unlocks, 0, 'an unbalanced release would free a drawer\'s or a lightbox\'s lock');
    });

    test('no card at all: nothing happens', () => {
        unlocks = 0;
        withCard(null, dismissLoginOverlay);
        assert.equal(unlocks, 0);
    });
});

// A page's explanation on its sign-in card may carry ONE link (v25.50 — the Pay Calculator's guide).
// The card is every page's way in, so the link may only lead somewhere else in the app.
describe('isAboutLinkAllowed — the sign-in card links only within the app', () => {
    test('a relative path to a page of the app is allowed, with a hash or a query', () => {
        for (const href of ['./paycalc-guide.html', './fip-guide.html#coupons', './index.html?m=2026-11']) {
            assert.equal(isAboutLinkAllowed(href), true, href);
        }
    });

    test('anything that could leave the app, or run code, is refused', () => {
        for (const href of ['https://example.com/', '//example.com/x', 'javascript:alert(1)', 'data:text/html,x',
            '/paycalc-guide.html', 'paycalc-guide.html', './x.html"onmouseover="y', ' ./x.html', '', null, undefined, 42]) {
            assert.equal(isAboutLinkAllowed(href), false, String(href));
        }
    });
});

// A REFUSED reset request is an ANSWER, not a lost connection (audit C12): the server's staff list
// lacks the name (404), or requests are switched off (503). Read as "check your connection", the
// member retried something no retry could change. The errors are built exactly as
// `requestPasswordReset` builds them; firebase-client.test.mjs pins that shape from its side.
describe('resetRequestFailureLine — what a failed reset request says', () => {
    const refused = (/** @type {number} */ status, /** @type {string} */ body) => new Error(`Server responded ${status}: ${body}`);

    test('404: the name is not on the server\'s list yet — contact the admin, not "check your connection"', () => {
        const line = resetRequestFailureLine(refused(404, '{"error":"Unknown member"}'), false);
        assert.equal(line, 'Your name isn’t on the app’s list for reset requests yet — contact the admin directly.');
    });

    test('503: requests are switched off — contact the admin', () => {
        const line = resetRequestFailureLine(refused(503, '{"error":"Reset requests are temporarily unavailable"}'), false);
        assert.equal(line, 'Reset requests aren’t available at the moment — contact the admin directly.');
    });

    test('a timeout may have arrived, whatever the error says — the wording that stops a repeat stays', () => {
        for (const err of [new Error('Timed out waiting for the server'), refused(404, '')]) {
            assert.match(resetRequestFailureLine(err, true), /^Couldn’t confirm the request reached the admin — it may have gone through\./);
        }
    });

    test('anything else keeps the connection line — a status only counts at the START of the message', () => {
        for (const err of [new TypeError('Failed to fetch'), refused(500, 'Server roster config invalid'), refused(429, ''),
            new Error('proxy said: Server responded 404: x'), null, undefined]) {
            assert.equal(resetRequestFailureLine(err, false), 'Couldn’t send the request — check your connection, or contact the admin directly.', String(err));
        }
    });

    test('no line names the PIN or tells the member to wait and retry for a refusal', () => {
        for (const line of [resetRequestFailureLine(refused(404, ''), false), resetRequestFailureLine(refused(503, ''), false)]) {
            assert.match(line, /contact the admin directly\.$/);
            assert.doesNotMatch(line, /connection|try again|PIN|!/i);
        }
    });
});

// THE CARD ITSELF: A CHANGE OF PERSON WHILE A SIGN-IN IS IN FLIGHT (review, Nov 2026)
// The grade and name pickers stayed live during the round trip, so a member could change the name
// under an attempt — and the EARLIER person's failure then landed on the new one: the reset link
// raised, the 30-second lock on the button, the password they had just typed wiped. Two defences, one
// test each: the pickers are inert in flight, and an attempt that settles for somebody no longer in
// the card paints nothing on it. The real card, the real sign-in core and the real session.js, on a
// fake DOM just wide enough for them; only the Firebase SDK is faked (above), and held by `signInGate`.
describe('the sign-in card — a sign-in in flight belongs to the person it was for', () => {
    // Two INVENTED colleagues, on the roster before a card draws its names: a failure prints whose password was refused.
    const grade = 'CEA', [A, B] = ['A. Haexample', 'B. Toexample'];
    serveInventedRows(teamMembers, [inventedRow({ name: A }), inventedRow({ name: B, currentWeek: 2 })]);

    /** @type {any} */ let savedWindow;
    /** Puts back the globals the last mounted card's DOM replaced. @type {(() => void)|null} */
    let restoreDom = null;
    before(() => {
        // The lock's 30-second timer is FAKED, so no test waits it out (or leaves it holding the run
        // open); the waits below are on `setImmediate`, which is left real.
        mock.timers.enable({ apis: ['setTimeout'] });
        savedWindow = /** @type {any} */ (globalThis).window;
    });
    after(() => {
        mock.timers.reset();
        restoreDom?.();
        /** @type {any} */ (globalThis).window = savedWindow;
    });
    beforeEach(() => {
        signInCode = 'auth/invalid-credential'; signOutCode = 'ok'; signInGate = null; onAnnounce = null;
        fakeAuth.currentUser = null; store.clear();
    });

    /** Mount a fresh inline card — login-overlay.js's own, drawn from login-markup.js in a real DOM, so every id
     *  the code reads must be in the markup — and hand back its controls.
     *  @param {string} [presetName] @param {(name: string) => void} [onSuccess] @param {string} [pageLabel] */
    function mount(presetName = '', onSuccess = () => {}, pageLabel = 'Settings') {
        restoreDom?.();
        const { document, window } = domFrom('<main id="cardHost"></main>');
        restoreDom = installDom(document, window);
        /** @type {any} */ (globalThis).window = window;
        initLoginOverlay({ pageLabel, onSuccess, host: document.getElementById('cardHost'), presetName });
        const overlay = /** @type {HTMLElement} */ (document.getElementById('loginOverlay'));
        const $ = (/** @type {string} */ sel) => /** @type {any} */ (overlay.querySelector(sel));
        return {
            notice: $('#loginNotice'), html: () => overlay.innerHTML,
            grade: $('#loginGrade'), name: $('#loginName'), password: $('#loginPassword'), submit: $('#loginSubmit'),
            error: $('#loginError'), reset: $('#loginResetRequest'), status: $('#loginStatus'),
            gradeTrigger: () => $('#loginGradeTrigger'), nameTrigger: () => $('#loginNameTrigger'),
            send: () => $('#loginForm').dispatchEvent(new Event('submit', { cancelable: true })),
        };
    }
    /** Let an attempt run to the end: its awaits are promise jobs, and `setImmediate` comes after them. @param {any} card */
    async function settle(card) {
        for (let i = 0; i < 200 && card.submit.textContent === 'Signing in…'; i++) await new Promise(r => setImmediate(r));
        assert.notEqual(card.submit.textContent, 'Signing in…', 'premise: the attempt settled');
    }
    /** Hold every sign-in open until the returned function is called. @returns {() => void} */
    function hold() {
        /** @type {() => void} */ let open = () => {};
        signInGate = new Promise(r => { open = () => { signInGate = null; r(); }; });
        return () => open();
    }

    // A GRADE NOBODY HOLDS IS NOT OFFERED (owner, 23 Nov 2026)
    // "Other Staff" is in CONFIG.GRADE_ORDER before anybody holds it; offered, it led to an empty name list.
    test('the grade picker offers only grades somebody holds — Other Staff appears with its first login', () => {
        const offered = () => [...mount().grade.options].map((/** @type {any} */ o) => o.value).filter(Boolean);
        assert.deepEqual(offered(), CONFIG.GRADE_ORDER.filter((/** @type {string} */ g) => getMembersForGrade(g).length > 0));
        // Take the real Other Staff rows out for the length of the test, so the empty grade is tested
        // whoever holds it today, then put back an invented one.
        const real = teamMembers.filter(m => m.role === 'Other Staff');
        for (const m of real) teamMembers.splice(teamMembers.indexOf(m), 1);
        const row = { name: 'Q. Example', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true };
        try {
            assert.ok(!offered().includes('Other Staff'), 'a grade nobody holds is not offered');
            teamMembers.push(/** @type {any} */ (row));
            assert.ok(offered().includes('Other Staff'), 'an invented Other Staff login brings the grade into the picker');
        } finally {
            if (teamMembers.includes(/** @type {any} */ (row))) teamMembers.splice(teamMembers.indexOf(/** @type {any} */ (row)), 1);
            teamMembers.push(...real);
        }
    });

    test('a remembered grade nobody holds any more is not restored — the card starts at the grade', () => {
        const real = teamMembers.filter(m => m.role === 'Other Staff');
        for (const m of real) teamMembers.splice(teamMembers.indexOf(m), 1);
        try {
            store.set('myb_login_grade', 'Other Staff');   // saved when Other Staff still had a login
            const card = mount();
            assert.equal(card.grade.value, '', 'a grade the picker does not offer was restored');
            assert.equal(card.name.disabled, true, 'an empty name list was offered');
        } finally { teamMembers.push(...real); }
    });

    // THE CALENDAR'S OWN CARD: a notice line, and no second way in
    // The line is for the callers that pass a notice, and a card with none says nothing.
    test('the Calendar\'s inline card has its notice line, empty, and offers no other way in', async () => {
        const card = mount('', () => {}, 'Calendar');
        assert.ok(card.html().includes('id="loginNotice"'), 'the inline card has no notice line');
        assert.ok(!card.html().includes('loginAlternative'), 'the front door offers another way in');
        await turns(); mock.timers.tick(0);
        assert.equal(card.notice.textContent, '', 'a card with no notice said something');
    });

    // A SLOW ANSWER IS NOT A FAILURE (external review, 23 Nov 2026)
    // On patchy Wi-Fi the card said "Couldn’t complete sign-in" at 8 seconds, and Firebase signed the
    // colleague in a moment later. 8 seconds now says the attempt is taking longer; the app ends it only at
    // `SIGN_IN_GIVE_UP_MS`; and an answer that still arrives opens the page.
    /** Let promise jobs and a few `setImmediate` turns run, the mocked clock standing still. */
    const turns = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
    /** A saved app session on this device for `name` — a returning colleague's. @param {string} name */
    const holdSession = (name) => store.set('myb_admin_session', JSON.stringify({ name, ver: 2, expiry: Date.now() + 86_400_000 }));

    test('at 8 seconds a sign-in still out says it is taking longer — no failure — and the answer opens the page', async () => {
        signInCode = 'ok';
        /** @type {string[]} */ const opened = [];
        const card = mount(A, (n) => { opened.push(n); });
        const release = hold();
        card.password.value = 'their-right-password-1';
        card.send();
        await turns();
        mock.timers.tick(8000);
        await turns();
        assert.equal(card.status.textContent, 'Sign-in is taking longer than usual…', 'the card says it is slow, in the owner\'s words');
        assert.equal(card.error.classList.contains('visible'), false, 'and says nothing has failed');
        assert.equal(card.submit.textContent, 'Signing in…', 'the attempt is still the card’s');
        release();
        await turns(60);
        assert.deepEqual(opened, [A], 'the answer, when it came, opened the page');
    });

    // THE REVIEWER'S CASE: a returning colleague, whose saved app session the ended attempt keeps (v24.56).
    test('ended by the app at 30 seconds, an answer that still signs a RETURNING colleague in opens the page', async () => {
        signInCode = 'ok';
        holdSession(A);
        /** @type {string[]} */ const opened = [];
        const card = mount(A, (n) => { opened.push(n); });
        const release = hold();
        card.password.value = 'their-right-password-1';
        card.send();
        await turns();
        mock.timers.tick(30_000);
        await settle(card);
        assert.equal(card.error.classList.contains('visible'), true, 'premise: the app ended the attempt and said so');
        assert.deepEqual(opened, []);
        release();
        await turns(60);
        assert.deepEqual(opened, [A], 'the late sign-in was not thrown away');
    });

    // A NEW sign-in has no saved session to keep: the ended attempt clears the device, and a request that lands
    // after it is signed back out (session.js, v24.38 — on a shared device nothing is left signed in behind
    // a card that said it failed). That safeguard stands: nothing opens.
    test('…but a first sign-in the app ended stays ended: a late landing is undone, and nothing opens', async () => {
        signInCode = 'ok';
        /** @type {string[]} */ const opened = [];
        const card = mount(A, (n) => { opened.push(n); });
        const release = hold();
        card.password.value = 'their-right-password-1';
        card.send();
        await turns();
        mock.timers.tick(30_000);
        await settle(card);
        release();
        await turns(60);
        assert.deepEqual(opened, []);
        assert.equal(fakeAuth.currentUser, null, 'the late landing was signed back out');
    });

    test('…and not once the card has moved to somebody else', async () => {
        signInCode = 'ok';
        holdSession(A);
        /** @type {string[]} */ const opened = [];
        const card = mount(A, (n) => { opened.push(n); });
        const release = hold();
        card.password.value = 'their-right-password-1';
        card.send();
        await turns();
        mock.timers.tick(30_000);
        await settle(card);
        card.name.value = B;
        release();
        await turns(60);
        assert.deepEqual(opened, [], 'A’s late answer opened nothing on a card now showing B');
    });

    // THE SET-PASSWORD STEP'S MARKER IS THERE BEFORE FIREBASE ANNOUNCES THE USER (review, 24 Nov 2026)
    // The forced set-password step runs only where its marker says a real sign-in just happened. It was
    // written once the attempt had answered — and the page can open before that: the Calendar's late-identity
    // watcher grants on Firebase's announcement once the app has ended the attempt, and page-session's hold
    // reloads on it even mid-attempt. Either way a member who typed their surname default was never asked to
    // choose their own password. `onAnnounce` stands where those listeners stand.
    const MARKER = () => PW_FORCE_PENDING_PREFIX + A;

    for (const [what, typed, says] of [['a password of their own', 'a-real-password-9', '1'], ['the surname', realIdentity.surnamePassword(A), 'ask']]) {
        test(`the marker says ${what} was typed, and is in place when Firebase announces the user mid-attempt (page-session's reload)`, async () => {
            signInCode = 'ok';
            holdSession(A);
            /** @type {(string|null)[]} */ const seen = [];
            onAnnounce = () => { seen.push(store.get(MARKER()) ?? null); };
            const card = mount(A);
            card.password.value = typed;
            card.send();
            await settle(card);
            assert.deepEqual([...seen, store.get(MARKER())], [says, says], 'the page could open on the announcement with no marker, or a wrong one');
        });
    }

    test('…and when the app had ended the attempt and the answer lands late (the Calendar\'s watcher)', async () => {
        signInCode = 'ok';
        holdSession(A);
        /** @type {(string|null)[]} */ const seen = [];
        onAnnounce = () => { seen.push(store.get(MARKER()) ?? null); };
        /** @type {string[]} */ const opened = [];
        const card = mount(A, (n) => { opened.push(n); });
        const release = hold();
        card.password.value = realIdentity.surnamePassword(A);
        card.send();
        await turns();
        mock.timers.tick(30_000);
        await settle(card);
        assert.equal(card.error.classList.contains('visible'), true, 'premise: the app ended the attempt');
        release();
        await turns(60);
        assert.deepEqual(seen, ['ask'], 'a grant on the late announcement found no set-password marker');
        assert.deepEqual(opened, [A], 'premise: the late answer opened the page');
        assert.equal(store.get(MARKER()), 'ask', 'the marker stays, saying what was typed, for the page that opened to consume');
    });

    test('a sign-in that fails takes the marker away again — nothing is left to ambush a later ordinary load', async () => {
        const card = mount(A);
        card.password.value = 'not-their-password';
        card.send();
        await settle(card);
        assert.equal(store.get(MARKER()), undefined, 'a failed sign-in left the set-password marker behind');
    });

    test('…and so does an ended attempt whose late answer is a NO', async () => {
        signInCode = 'ok';
        holdSession(A);
        const card = mount(A);
        const release = hold();
        card.password.value = 'miller-surname-default';
        card.send();
        await turns();
        mock.timers.tick(30_000);
        await settle(card);
        assert.equal(store.get(MARKER()), '1', 'held while the ended attempt could still answer');
        signInCode = 'auth/invalid-credential';
        release();
        await turns(60);
        assert.equal(store.get(MARKER()), undefined, 'the late NO left the marker behind');
    });

    test('a marker that was there before the attempt is not the attempt\'s to take away', async () => {
        store.set(MARKER(), '1');   // a sign-in another page has not consumed yet
        const card = mount(A);
        card.password.value = 'not-their-password';
        card.send();
        await settle(card);
        assert.equal(store.get(MARKER()), '1');
    });

    // A LATE ANSWER AFTER A NEWER ATTEMPT THAT FAILED (review, 24 Nov 2026): the same colleague tries again
    // once the app has ended the first attempt, mistypes, and the first then lands. It was their own correct
    // password and Firebase holds the account whatever the card does, so it opens the page — and the second
    // attempt's NO must not take the first one's marker with it.
    test('an ended attempt that lands after a newer attempt FAILED still opens the page, with its marker', async () => {
        signInCode = 'ok';
        holdSession(A);
        /** @type {string[]} */ const opened = [];
        const card = mount(A, (n) => { opened.push(n); });
        const release = hold();
        card.password.value = 'miller-surname-default';
        card.send();
        await turns();
        mock.timers.tick(30_000);
        await settle(card);
        // The second attempt, not held, and wrong.
        signInGate = null;
        signInCode = 'auth/invalid-credential';
        card.password.value = 'a-mistype';
        card.send();
        await settle(card);
        assert.match(card.error.textContent, /^Password not recognised/, 'premise: the newer attempt failed');
        assert.equal(store.get(MARKER()), '1', 'the newer attempt\'s NO took the ended attempt\'s marker');
        signInCode = 'ok';
        release();
        await turns(60);
        assert.deepEqual(opened, [A], 'the first attempt\'s own correct password was thrown away');
        assert.equal(store.get(MARKER()), '1');
    });

    // …AND ONE THAT LANDS WHILE THE RETRY IS STILL IN FLIGHT (external review of v26.67). The same colleague, the
    // same mistype — but the first attempt answers while the second is still out, and the second fails after it.
    // The late answer was dropped (an attempt was running), so the card said "Password not recognised" over a
    // colleague Firebase had signed in. It is held now, and opens the page once the retry has failed.
    /** Two attempts by A: the first right and answering late, the second a mistype — each answering when the test
     *  opens its gate. `held`: this device already holds A's session. @param {boolean} [held] @returns {{ card: any, opened: string[], landFirst: () => void, failSecond: () => void }} */
    const retryInFlight = (held = true) => {
        signInCode = 'auth/invalid-credential';   // any further candidate the ladder tries for the mistype
        if (held) holdSession(A);
        /** @type {string[]} */ const opened = [];
        const card = mount(A, (n) => { opened.push(n); });
        /** @type {() => void} */ let landFirst = () => {};
        /** @type {() => void} */ let failSecond = () => {};
        signInScript = [{ gate: new Promise(r => { landFirst = () => r(); }), code: 'ok' },
                        { gate: new Promise(r => { failSecond = () => r(); }), code: 'auth/invalid-credential' }];
        return { card, opened, landFirst: () => landFirst(), failSecond: () => failSecond() };
    };
    /** Send the right password, let the app end it at 30 seconds, then send a mistype that stays in flight. @param {any} card */
    const firstEndedThenRetry = async (card) => {
        card.password.value = 'their-right-password-1';
        card.send();
        await turns();
        mock.timers.tick(30_000);
        await settle(card);
        assert.equal(card.error.classList.contains('visible'), true, 'premise: the app ended the first attempt');
        card.password.value = 'a-mistype';
        card.send();
        await turns();
        assert.equal(card.submit.textContent, 'Signing in…', 'premise: the retry is in flight');
    };

    test('the first attempt lands WHILE the retry is in flight and the retry then fails: the page opens', async () => {
        try {
            const { card, opened, landFirst, failSecond } = retryInFlight();
            await firstEndedThenRetry(card);
            landFirst();
            await turns(60);
            assert.deepEqual(opened, [], 'nothing opens over a retry still in flight');
            failSecond();
            await turns(60);
            assert.deepEqual(opened, [A], 'the card said "Password not recognised" over a colleague Firebase had signed in');
            assert.equal(card.error.classList.contains('visible'), false, 'and no failure is left on the card');
            assert.equal(store.get(MARKER()), '1', 'the set-password step still follows the first attempt\'s sign-in');
        } finally { signInScript = []; }
    });

    // …AND A RETRY THAT TIMES OUT TOO (external review of v26.69). The first lands while the retry is out, and the app
    // then ends the retry as well: the page opens on the first, and the retry's own answer is still to come. Opening
    // returned before that answer was waited for, so its hold on the set-password marker was never released — and the
    // next sign-in that failed left the marker behind, for a load that should never have seen it.
    test('the retry is ended too: the page opens on the first, and the retry\'s answer still releases its hold', async () => {
        try {
            const { card, opened, landFirst, failSecond } = retryInFlight();
            await firstEndedThenRetry(card);
            landFirst();
            await turns(60);
            mock.timers.tick(30_000);
            await turns(60);
            assert.deepEqual(opened, [A], 'premise: the page opened on the first attempt');
            store.delete(MARKER());   // the page that opened consumed it
            failSecond();             // the retry's own answer arrives, a NO
            await turns(60);
            signInCode = 'auth/invalid-credential';
            const later = mount(A);
            later.password.value = 'not-their-password';
            later.send();
            await settle(later);
            assert.match(later.error.textContent, /^Password not recognised/, 'premise: the later sign-in failed');
            assert.equal(store.get(MARKER()), undefined, 'the retry\'s unreleased hold kept the marker after a failed sign-in');
        } finally { signInScript = []; }
    });

    test('…but not once the card has moved to somebody else, or Firebase no longer holds their account', async () => {
        try {
            // Moved to B while the retry was out: the late answer is A's, and B is in front of the card.
            const moved = retryInFlight();
            await firstEndedThenRetry(moved.card);
            moved.landFirst();
            await turns(60);
            moved.card.name.value = B;
            moved.failSecond();
            await turns(60);
            assert.deepEqual(moved.opened, [], 'A\'s late answer opened the page in front of B');
        } finally { signInScript = []; }
        try {
            // Signed out since (here or in another tab): Firebase holds nobody, so the retry's own failure stands.
            const out = retryInFlight();
            await firstEndedThenRetry(out.card);
            out.landFirst();
            await turns(60);
            fakeAuth.currentUser = null;
            out.failSecond();
            await turns(60);
            assert.deepEqual(out.opened, [], 'a page opened for an account that had been signed out');
            assert.match(out.card.error.textContent, /^Password not recognised/, 'the retry\'s own failure is shown');
        } finally { signInScript = []; }
        try {
            // A FIRST sign-in on this device (31.04 check): the retry's failure signs Firebase out, and nothing waits for
            // that — so until it lands, Firebase still names A, and the page opened on an account about to go.
            store.clear();
            const first = retryInFlight(false);
            await firstEndedThenRetry(first.card);
            first.landFirst();
            await turns(60);
            assert.ok(fakeAuth.currentUser, 'premise: the first attempt signed them in');
            /** @type {() => void} */ let signedOut = () => {};
            signOutGate = new Promise(r => { signedOut = () => r(); });
            first.failSecond();
            await turns(60);
            signedOut();
            await turns();
            assert.deepEqual(first.opened, [], 'the page opened on an account being signed out');
            assert.match(first.card.error.textContent, /^Password not recognised/);
        } finally { signInScript = []; signOutGate = null; }
    });

    test('premise: a grade with two members to switch between', () => {
        assert.ok(grade && A && B && A !== B);
    });

    test('the grade and name pickers, and their triggers, are inert while the sign-in is in flight — and come back after', async () => {
        const card = mount(A);
        assert.equal(card.name.value, A, 'premise: the preset chose the person');
        const release = hold();
        card.password.value = 'not-their-password-1';
        card.send();
        assert.equal(card.grade.disabled, true, 'the grade picker stayed live in flight');
        assert.equal(card.name.disabled, true, 'the name picker stayed live in flight');
        assert.equal(card.gradeTrigger().disabled, true, 'the grade trigger stayed tappable in flight');
        assert.equal(card.nameTrigger().disabled, true, 'the name trigger stayed tappable in flight');
        release();
        await settle(card);
        assert.equal(card.grade.disabled, false);
        assert.equal(card.name.disabled, false, 'a grade is chosen, so the name is choosable again');
        assert.equal(card.gradeTrigger().disabled, false);
        assert.equal(card.nameTrigger().disabled, false);
    });

    test('a failure that lands after the card has moved to somebody else is not painted on them — and still counts for its own person', async () => {
        const card = mount(A);
        // A's first two wrong passwords: the second raises the reset link, as it should — for A.
        for (let i = 0; i < 2; i++) { card.password.value = `wrong-${i}-for-A`; card.send(); await settle(card); }
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), true, 'premise: A was pointed at a reset');
        // A's THIRD, held in flight; meanwhile the card moves to B (a pick from a sheet already closing
        // when Enter was pressed lands like this) and B types their own password.
        const release = hold();
        card.password.value = 'wrong-2-for-A';
        card.send();
        card.name.value = B;
        card.name.dispatchEvent(new Event('change'));
        card.password.value = 'what-B-typed';
        release();
        await settle(card);
        assert.equal(card.password.value, 'what-B-typed', 'A’s failure wiped the password B had typed');
        assert.equal(card.error.classList.contains('visible'), false, 'A’s error was shown to B');
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), false, 'A’s reset emphasis was put on B');
        assert.equal(card.submit.disabled, false, 'A’s 30-second lock was put on B');
        assert.equal(card.submit.textContent, 'Sign in →');
        // …and it was A's third failure all the same: back to A, the lock is theirs.
        card.name.value = A;
        card.name.dispatchEvent(new Event('change'));
        assert.equal(card.submit.textContent, 'Try again in 30 seconds', 'the failure was dropped rather than counted for A');
        assert.equal(card.submit.disabled, true);
    });

    // THE BUTTON AS THE CARD STANDS WHEN THE ATTEMPT SETTLES (24-hour check, 22 Nov 2026): a change of person in
    // flight cannot repaint the button (`showLockFor` stands aside while `_signingIn`), so the attempt does it on
    // the way out. Without that, a card moved back to a LOCKED person mid-flight offered them "Sign in →".
    test('a card moved back to a locked person while somebody else’s sign-in is in flight shows their lock when it settles', async () => {
        const card = mount(B);
        for (let i = 0; i < 3; i++) { card.password.value = `wrong-${i}-for-B`; card.send(); await settle(card); }
        assert.equal(card.submit.textContent, 'Try again in 30 seconds', 'premise: B is locked');
        card.name.value = A;
        card.name.dispatchEvent(new Event('change'));
        assert.equal(card.submit.textContent, 'Sign in →', 'premise: the lock is B’s alone');
        const release = hold();
        card.password.value = 'wrong-for-A';
        card.send();
        card.name.value = B;   // back to B, mid-flight (a pick from a sheet already closing)
        card.name.dispatchEvent(new Event('change'));
        release();
        await settle(card);
        assert.equal(card.submit.textContent, 'Try again in 30 seconds', 'B was offered a sign-in inside their own lock');
        assert.equal(card.submit.disabled, true);
    });

    // ONE LOCK EACH (31.04 check): the card kept a single lock, so B's third failure let A off theirs early.
    test('two people locked on one card each keep their own 30 seconds, and each is let go when theirs ends', async () => {
        const card = mount(A);
        const show = (/** @type {string} */ who) => { card.name.value = who; card.name.dispatchEvent(new Event('change')); return card.submit.textContent; };
        const failThree = async (/** @type {string} */ who) => {
            for (let i = 0; i < 3; i++) { card.password.value = `wrong-${i}-for-${who}`; card.send(); await settle(card); }
            assert.equal(card.submit.textContent, 'Try again in 30 seconds', `premise: ${who} is locked`);
        };
        await failThree(A);
        mock.timers.tick(10_000);
        show(B);
        await failThree(B);
        assert.equal(show(A), 'Try again in 30 seconds', 'B’s lock took the place of A’s');
        show(B);
        mock.timers.tick(20_000);   // A's thirty seconds are up, and B has ten to go
        assert.equal(card.submit.textContent, 'Try again in 30 seconds', 'A’s lock ending let B off early');
        assert.equal(card.submit.disabled, true);
        assert.equal(show(A), 'Sign in →', 'A’s own lock never ended');
        show(B);
        mock.timers.tick(10_000);
        assert.deepEqual([card.submit.textContent, card.submit.disabled], ['Sign in →', false], 'B’s own lock never ended');
    });

    // ESCAPE GOES WHERE THE CARD'S OWN WAY BACK GOES (31.04 check). It always followed the link's `./`, so a caller that
    // had put its own button there (the Calendar's come-back card) had to catch the key first.
    test('Escape on the full-screen card is its back button: the caller’s where it has one, and nothing mid-sign-in', async () => {
        for (const lead of [false, true]) {
            mount();   // a fresh DOM, whose inline card goes
            const document = /** @type {any} */ (globalThis).document;
            document.getElementById('loginOverlay').remove();
            let went = 0, beneath = 0;
            document.addEventListener('keydown', () => { beneath++; });
            initLoginOverlay({ pageLabel: 'Calendar', presetName: A, onSuccess: () => {},
                alternative: { label: '← Back', lead, onSelect: () => { went++; } } });
            const location = { href: 'here' };
            Object.defineProperty(globalThis.window, 'location', { value: location, configurable: true });
            const overlay = document.getElementById('loginOverlay');
            const press = (/** @type {string} */ key) => overlay.querySelector('#loginPassword')
                .dispatchEvent(Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key }));
            press('Tab');
            assert.deepEqual([went, location.href], [0, 'here'], 'only Escape leaves');
            const release = hold();
            overlay.querySelector('#loginPassword').value = 'anything-at-all';
            overlay.querySelector('#loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
            await turns();
            press('Escape');
            assert.deepEqual([went, location.href], [0, 'here'], 'Escape left a sign-in in flight');
            release();
            await turns(60);
            beneath = 0;
            press('Escape');
            // With `lead` the button is the notice's, not the way back: the link stays, and Escape follows it.
            assert.deepEqual([went, location.href, beneath], lead ? [0, './', 1] : [1, 'here', 0], `lead: ${lead}`);
        }
    });

    test('"Choose your name first." sends the caret to the name picker’s trigger, as the grade line does', async () => {
        const card = mount();
        card.grade.value = grade;
        card.grade.dispatchEvent(new Event('change'));
        card.submit.focus();   // where a tap on the button leaves it
        card.password.value = 'anything-at-all';
        card.send();
        await new Promise(r => setImmediate(r));
        assert.equal(card.error.textContent, 'Choose your name first.');
        assert.equal(/** @type {any} */ (globalThis).document.activeElement, card.nameTrigger(), 'the caret stayed on the button');
    });
});

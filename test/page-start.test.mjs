// @ts-check
// @lane unit
/**
 * page-start.test.mjs — the one start-up every card-opening page goes through (page-start.js).
 * Run with: node --test --experimental-test-module-mocks test/page-start.test.mjs
 *
 * The skeleton's real `startPage` is driven against recording stand-ins for everything it touches —
 * the Back guard, the policy, the card, the session, the reporters — and the assertions are on the
 * ORDER of what happened, because order is the substance: a page run before the Back guard, a page run
 * for a login it is not for, or a page run for nobody are each a defect this module exists to end.
 * page-contract-parity.test.mjs proves each coordinator starts through it; this proves what it does.
 */

import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

/** Everything the skeleton did, in order. @type {string[]} */
let log = [];
/** @type {{ name: string }|null} */ let session = null;
/** What the policy answers, by member (null = signed out). @type {(member: string|null) => string} */
let policy = (m) => (m ? 'allow' : 'login');
/** The card as last opened. @type {any} */ let card = null;
/** `sessionReady`'s waiting callbacks, fired by `ready()`. @type {Function[]} */ let readyCbs = [];
const sessionReady = { then(/** @type {Function} */ cb) { readyCbs.push(cb); return this; } };
const ready = () => { const cbs = readyCbs; readyCbs = []; cbs.forEach(cb => cb(true)); };

/** WHAT EACH STEP WAS HANDED, kept as well as logged: the order says a step ran, and only the argument says it ran on
 *  the Firebase session being established rather than on nothing. @type {Promise<boolean>|null} */
let establishing = null;
/** @type {any} */ let resolvedWith = null;
/** @type {any} */ let guardOpts = null;
/** @type {any} */ let pwForceOpts = null;
let oldAddressReads = 0;
/** What the forced set-password step answers. @type {() => Promise<boolean>} */ let pwForceAnswer = async () => false;
mock.module('../session.js', { namedExports: {
    getSession: () => session,
    ensureNamedSession: (/** @type {string} */ n) => { log.push(`ensure:${n}`); establishing = Promise.resolve(true); return establishing; },
    resolveSession: (/** @type {any} */ v) => { resolvedWith = v; log.push(v === false ? 'resolve:false' : 'resolve'); },
    sessionReady,
} });
mock.module('../page-session.js', { namedExports: {
    reloadIfRestoredForSomeoneElse: () => log.push('backGuard'),
    rebaseRestoreGuard: () => log.push('rebase'),
    guardNamedSession: (/** @type {any} */ o) => { guardOpts = o; log.push(`guard:${o.page}:${o.member}${o.about ? ':about' : ''}`); },
} });
mock.module('../auth-policy.js', { namedExports: {
    requirePage: (/** @type {any} */ snap, /** @type {string} */ page) => {
        log.push(`decide:${page}:${snap.status}:${snap.member}`);
        return { decision: policy(snap.member), reason: 'test' };
    },
} });
mock.module('../login-overlay.js', { namedExports: {
    initLoginOverlay: (/** @type {any} */ o) => { card = o; log.push(`card:${o.pageLabel}`); },
    dismissLoginOverlay: () => log.push('dismiss'),
} });
mock.module('../password-force.js', { namedExports: { initPasswordForce: (/** @type {string} */ n, /** @type {any} */ o) => { pwForceOpts = o; log.push(`pwForce:${n}`); return pwForceAnswer(); } } });
mock.module('../old-address.js', { namedExports: { cameFromOldAddress: () => { oldAddressReads++; return null; } } });
mock.module('../error-reporter.js', { namedExports: { initErrorReporter: () => log.push('errorReporter') } });
mock.module('../usage-reporter.js', { namedExports: { recordUsage: (/** @type {string} */ p, /** @type {string} */ n) => log.push(`usage:${p}:${n}`) } });
// markPageDrawn (the moment Satin's loading sheet may lift) is counted apart from `log`, whose order the tests compare.
let drawnMarks = 0;
mock.module('../perf-reporter.js', { namedExports: { recordPageLatency: (/** @type {string} */ p, /** @type {string} */ n) => log.push(`latency:${p}:${n}`),
    markPageDrawn: () => { drawnMarks += 1; } } });

global.window = /** @type {any} */ ({ location: { reload: () => log.push('reload') } });

const { startPage } = await import('../page-start.js');

/** A card-opening page with recording parts, as a coordinator writes one. @param {Record<string, any>} [over] */
const spec = (over = {}) => ({
    page: 'admin', label: 'Admin',
    run: (/** @type {string} */ m, /** @type {any} */ ctx) => log.push(`run:${m}${ctx.inPlace ? ':inPlace' : ''}`),
    refuse: (/** @type {any} */ d, /** @type {any} */ ctx) => log.push(`refuse:${d.decision}:${ctx.member}${ctx.inPlace ? ':inPlace' : ''}`),
    ...over,
});
/** Sign in on the card that is up: the card has saved the session, then calls its onSuccess. @param {string|null} name */
const signInAs = (name) => { session = name ? { name } : null; log = []; card.onSuccess(name); };

beforeEach(() => { log = []; session = null; card = null; readyCbs = []; establishing = null; resolvedWith = null; guardOpts = null; pwForceOpts = null; policy = (m) => (m ? 'allow' : 'login'); });

describe('startPage — at load', () => {
    test('allowed: the Back guard FIRST, then the decision, the session step, and only then the page', () => {
        session = { name: 'A. Member' };
        startPage(spec());
        assert.deepEqual(log, ['backGuard', 'decide:admin:named:A. Member', 'dismiss',
            'ensure:A. Member', 'resolve', 'guard:admin:A. Member', 'pwForce:A. Member', 'run:A. Member']);
        // EACH STEP WAITS ON THE SESSION BEING ESTABLISHED, not on a value that is ready at once. `sessionReady` fulfilled
        // early starts every write before Firebase knows the member; a guard handed nothing decides while the auth
        // store is still settling and puts the sign-in over a good session; and the set-password step without its
        // barrier asks Firestore before there is an account to ask as.
        assert.ok(establishing, 'premise: the member\'s Firebase session was asked for');
        assert.equal(resolvedWith, establishing, 'sessionReady was fulfilled with something other than the session being established');
        assert.equal(guardOpts.established, establishing, 'the session guard does not wait for the session it guards');
        assert.equal(guardOpts.pageLabel, 'Admin', 'the lost-session card is not titled as the page\'s own card is');
        assert.equal(pwForceOpts?.ready, sessionReady, 'the forced set-password step has no session barrier');
        log = []; ready();
        assert.deepEqual(log, ['errorReporter', 'usage:admin:A. Member', 'latency:admin:A. Member'],
            'the reporter and the counts wait for the session — never bare (AUTH_AND_SESSIONS 13)');
    });

    test('an arrival through the old address is read on every page, signed out or not', () => {
        for (const s of [null, { name: 'A. Member' }]) {
            const before = oldAddressReads;
            session = s;
            startPage(spec());
            assert.equal(oldAddressReads, before + 1, s ? 'signed in' : 'signed out');
        }
    });

    test('a set-password step that fails never becomes an unhandled rejection on the page', async () => {
        /** @type {unknown[]} */ const unhandled = [];
        const note = (/** @type {unknown} */ e) => { unhandled.push(e); };
        process.on('unhandledRejection', note);
        pwForceAnswer = async () => { throw new Error('the step failed'); };
        try {
            session = { name: 'A. Member' };
            startPage(spec());
            assert.ok(log.includes('pwForce:A. Member'), 'premise: the step was started');
            await new Promise(r => setImmediate(r));
            assert.deepEqual(unhandled, []);
        } finally { process.off('unhandledRejection', note); pwForceAnswer = async () => false; }
    });

    test('signed out: the card, and nothing of the page or the session', () => {
        startPage(spec({ about: { lines: ['What Admin is.'] } }));
        assert.deepEqual(log, ['backGuard', 'decide:admin:signedOut:null', 'card:Admin']);
        assert.deepEqual(card.about, { lines: ['What Admin is.'] }, 'the card carries the page\'s explanation');
        assert.deepEqual(readyCbs, [], 'nothing waits on a session that does not exist yet — sessionReady is one-shot');
    });

    test('refused: the refusal, with sessionReady settled false — never the page, never a session started', () => {
        session = { name: 'O. Staff' };
        policy = () => 'forbidden';
        startPage(spec());
        assert.deepEqual(log, ['backGuard', 'decide:admin:named:O. Staff', 'dismiss', 'resolve:false', 'refuse:forbidden:O. Staff']);
    });

    test('refused, where the refusal is a page of its own: the session step too, but no latency sample', () => {
        session = { name: 'O. Staff' };
        policy = () => 'forbidden';
        startPage(spec({ refusalKeepsSession: true }));
        assert.deepEqual(log, ['backGuard', 'decide:admin:named:O. Staff', 'dismiss',
            'ensure:O. Staff', 'resolve', 'guard:admin:O. Staff', 'pwForce:O. Staff', 'refuse:forbidden:O. Staff']);
        log = []; ready();
        assert.deepEqual(log, ['errorReporter', 'usage:admin:O. Staff'], 'a refusal is a real view, counted; nothing loads, so nothing is timed');
    });

    test('a page that owns its auth chain (establish: false) has no session touched on any path', () => {
        session = { name: 'A. Member' };
        startPage(spec({ establish: false }));
        policy = () => 'forbidden';
        startPage(spec({ establish: false }));
        assert.deepEqual(log.filter(e => /^(ensure|resolve|guard|pwForce)/.test(e)), []);
        assert.deepEqual(readyCbs, []);
    });

    test('the page\'s own decision is asked with the session and the policy\'s answer to hand', () => {
        session = { name: 'A. Member' };
        /** @type {any[]} */ const seen = [];
        startPage(spec({ decide: (/** @type {any} */ s, /** @type {() => any} */ byPolicy) => { seen.push(s.name); return byPolicy(); } }));
        assert.deepEqual(seen, ['A. Member']);
        assert.ok(log.includes('run:A. Member'));
    });

    // THE PAGE'S ANSWER IS THE ONE ACTED ON. The policy here allows every signed-in member; a page whose own decision is
    // narrower (Operations for a login with no claim to it) or softer (the Pay Calculator's unconfirmed member) must get
    // what IT said — a start-up that asked the page and then acted on the policy runs the page for a login it refused.
    test('…and what the page decides is what happens, whatever the policy alone would have said', () => {
        session = { name: 'O. Staff' };
        startPage(spec({ decide: () => ({ decision: 'forbidden', reason: 'the page\'s own' }) }));
        assert.ok(!log.some(e => e.startsWith('run:')), 'the page ran for a login its own decision refused');
        assert.deepEqual(log.slice(-2), ['resolve:false', 'refuse:forbidden:O. Staff']);
        log = [];
        session = null;
        startPage(spec({ decide: () => ({ decision: 'login', reason: 'the page\'s own' }) }));
        assert.deepEqual(log, ['backGuard', 'card:Admin'], 'the page asked for a sign-in and did not get the card');
        log = [];
        session = { name: 'A. Member' };
        startPage(spec({ establish: false, decide: () => ({ decision: 'soft-allow', reason: 'unconfirmed' }) }));
        assert.deepEqual(log, ['backGuard', 'dismiss', 'run:A. Member'], 'a soft allow — the Pay Calculator\'s unconfirmed member — did not run the page');
    });

    test('the lost-session card is told what the page is', () => {
        session = { name: 'A. Member' };
        startPage(spec({ about: { lines: ['x'] }}));
        assert.ok(log.includes('guard:admin:A. Member:about'));
    });

    test('a page that hands over both a run and an again — or neither — is refused at once', () => {
        assert.throws(() => startPage(spec({ again: () => {} })), TypeError);
        assert.throws(() => startPage(spec({ run: undefined })), TypeError);
        assert.deepEqual(log, [], 'before the Back guard: nothing is half-started');
    });
});

describe('startPage — after an in-place sign-in (the card\'s onSuccess)', () => {
    test('allowed: the Back guard rebased, decided AGAIN for whoever signed in, then the page — in place', () => {
        startPage(spec());
        signInAs('B. Member');
        assert.deepEqual(log, ['rebase', 'decide:admin:named:B. Member', 'dismiss',
            'ensure:B. Member', 'resolve', 'guard:admin:B. Member', 'pwForce:B. Member', 'run:B. Member:inPlace']);
    });

    test('a login the page is not for gets the refusal, and the page NEVER runs (the v26.85 defect)', () => {
        startPage(spec({ refusalKeepsSession: true }));
        policy = (m) => (m === 'O. Staff' ? 'forbidden' : m ? 'allow' : 'login');
        signInAs('O. Staff');
        assert.ok(!log.some(e => e.startsWith('run:')), 'the page ran for a login it refuses');
        assert.deepEqual(log, ['rebase', 'decide:admin:named:O. Staff', 'dismiss',
            'ensure:O. Staff', 'resolve', 'guard:admin:O. Staff', 'pwForce:O. Staff', 'refuse:forbidden:O. Staff:inPlace'],
            'the card is dismissed, then the refusal is drawn for them');
    });

    test('no session by then: a reload into a fresh sign-in, and the page never runs for nobody', () => {
        startPage(spec());
        signInAs(null);
        assert.deepEqual(log, ['reload']);
    });

    test('a page that throws mid-wiring reloads, never stays half-built', () => {
        startPage(spec({ run: (/** @type {string} */ m, /** @type {any} */ ctx) => { log.push('run'); if (ctx.inPlace) throw new Error('wiring'); } }));
        signInAs('B. Member');
        assert.deepEqual(log.slice(-2), ['run', 'reload']);
    });

    test('a decision that still says sign in, after a sign-in, reloads rather than re-open the card over itself', () => {
        startPage(spec());
        policy = () => 'login';
        signInAs('B. Member');
        assert.deepEqual(log, ['rebase', 'decide:admin:named:B. Member', 'reload']);
    });
});

describe('startPage — a page whose start is the rest of its init (again)', () => {
    /** An `init` written as Operations, Link Designer and the Pay Calculator write theirs. */
    function makeInit(/** @type {Record<string, any>} */ over = {}) {
        const init = () => {
            log.push('init');
            if (!startPage({ page: 'operations', label: 'Operations', again: init,
                refuse: (/** @type {any} */ d, /** @type {any} */ ctx) => log.push(`refuse:${ctx.member}${ctx.inPlace ? ':inPlace' : ''}`), ...over })) return;
            log.push(`body:${session?.name}`);
        };
        return init;
    }

    test('allowed at load: the session step, then startPage says carry on', () => {
        session = { name: 'G. Admin' };
        makeInit()();
        assert.deepEqual(log, ['init', 'backGuard', 'decide:operations:named:G. Admin', 'dismiss',
            'ensure:G. Admin', 'resolve', 'guard:operations:G. Admin', 'pwForce:G. Admin', 'body:G. Admin']);
    });

    test('signed out: the card, and the body is not reached', () => {
        makeInit()();
        assert.deepEqual(log, ['init', 'backGuard', 'decide:operations:signedOut:null', 'card:Operations']);
    });

    test('after a sign-in: init runs again, decided afresh, and the body runs once', () => {
        makeInit()();
        signInAs('G. Admin');
        assert.deepEqual(log, ['rebase', 'init', 'backGuard', 'decide:operations:named:G. Admin', 'dismiss',
            'ensure:G. Admin', 'resolve', 'guard:operations:G. Admin', 'pwForce:G. Admin', 'body:G. Admin']);
    });

    test('after a sign-in the page is not for: the refusal, in place, and the body is never reached', () => {
        makeInit()();
        policy = (m) => (m === 'A. Member' ? 'forbidden' : m ? 'allow' : 'login');
        signInAs('A. Member');
        assert.ok(!log.some(e => e.startsWith('body:')), 'the page ran for a login it refuses');
        assert.deepEqual(log.slice(-3), ['dismiss', 'resolve:false', 'refuse:A. Member:inPlace']);
    });

    test('a load after that is not "in place": the re-entry flag does not outlive its pass', () => {
        makeInit()();
        signInAs('G. Admin');
        log = []; policy = () => 'forbidden';
        makeInit()();
        assert.deepEqual(log.slice(-1), ['refuse:G. Admin']);
    });
});

test('the page is marked drawn once startPage has decided — after the page, the card or the refusal is drawn, never before', async () => {
    const before = drawnMarks;
    let drawnWhenRun = -1;
    startPage(spec());                                         // signed out: the card
    session = { name: 'A. Member' };
    startPage(spec({ run: () => { drawnWhenRun = drawnMarks; } })); // allowed: the page
    assert.equal(drawnWhenRun, before, 'not yet marked while the page is being drawn');
    await Promise.resolve();
    assert.equal(drawnMarks, before + 2, 'marked once each start has finished drawing');
});

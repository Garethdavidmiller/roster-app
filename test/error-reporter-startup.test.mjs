// @ts-check
// @lane unit
/**
 * error-reporter-startup.test.mjs — what the reporter does BEFORE it is started, and how much one page
 * load may write (v28.78).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/error-reporter-startup.test.mjs   (part of test:unit)
 *
 * Until v28.78 the listeners were attached by initErrorReporter, after the page's sign-in had settled, so
 * every error thrown while a page loaded was lost — when most faults happen. And the dedup is per message,
 * so one fault whose message changed each time wrote a record on every firing. This drives the real
 * module through the window events a browser fires and asserts on the payloads handed to logClientError,
 * as error-reporter-wiring.test.mjs does; it is a file of its own because it needs a page that has NOT
 * been started, and that file starts its reporter at import.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {any[]} */
const writes = [];
mock.module('../firebase-client.js', { namedExports: { logClientError: (/** @type {any} */ rec) => { writes.push(rec); }, auth: null } });
mock.module('../ls.js', { namedExports: { lsGet: () => JSON.stringify({ name: 'G. Miller' }), lsSet: () => {} } });
mock.module('../session.js', { namedExports: { AUTH_KEY: 'test_auth_key' } });
const _realRosterData = await import('../roster-data.js?real');   // spread first: only what is named is replaced
mock.module('../roster-data.js', { namedExports: { ..._realRosterData, APP_VERSION: '99.99' } });

/** @type {Record<string, (e: any) => void>} */
const listeners = {};
/** How many times each event was LISTENED FOR — `listeners` keeps only the last, so a second attach is seen
 *  only here. @type {Record<string, number>} */
const attached = {};
globalThis.window = /** @type {any} */ ({
    addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => { listeners[type] = fn; attached[type] = (attached[type] ?? 0) + 1; },
});
globalThis.location = /** @type {any} */ ({ hostname: 'myb-roster.web.app', pathname: '/admin.html', search: '' });
if (typeof globalThis.navigator === 'undefined') {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
}

const { initErrorReporter, _resetReporterForTest, MAX_ERRORS_PER_LOAD, ERROR_LIMIT_MESSAGE } = await import('../error-reporter.js');
const { lastErrorLine, _resetLastErrorForTest } = await import('../last-error.js');

const OWN = 'https://myb-roster.web.app/admin-app.js';
const throwError = (/** @type {string} */ message) => listeners.error({ error: new Error(message), message, filename: OWN });

beforeEach(() => { writes.length = 0; _resetReporterForTest(); _resetLastErrorForTest(); });

describe('an error thrown while the page loads is held, then written once the reporter starts', () => {
    test('the listeners are attached when the module loads, before initErrorReporter', () => {
        assert.equal(typeof listeners.error, 'function', 'no "error" listener until started — start-up errors are lost');
        assert.equal(typeof listeners.unhandledrejection, 'function', 'no "unhandledrejection" listener until started');
    });

    test('nothing is written before the start; everything held is written at it, oldest first', () => {
        throwError('the grid threw while the page loaded');
        listeners.unhandledrejection({ reason: new Error('a read rejected before sign-in settled') });
        assert.deepEqual(writes, [], 'a write before the session settles is refused by the rules, and the record lost');
        initErrorReporter();
        assert.deepEqual(writes.map(w => w.message), ['the grid threw while the page loaded', 'a read rejected before sign-in settled']);
        throwError('and one after the start');
        assert.equal(writes.at(-1).message, 'and one after the start', 'once started, each is written as it comes');
    });

    test('the held errors are still filtered and deduplicated', () => {
        throwError('the same start-up fault');
        throwError('the same start-up fault');
        listeners.error({ error: null, message: 'Script error.', filename: '' });
        initErrorReporter();
        assert.deepEqual(writes.map(w => w.message), ['the same start-up fault']);
    });

    test('a second start writes nothing twice', () => {
        throwError('held once');
        initErrorReporter();
        initErrorReporter();
        assert.equal(writes.length, 1);
    });

    test('…and attaches nothing twice: a second start leaves one slow-save listener, not two (mutation audit, Dec 2026)', () => {
        // The test above stays green without the guard — the held list is already empty by the second start. What
        // the guard alone prevents is a SECOND slow-save listener, which would run every slow save through the
        // diagnostic twice — spending its per-page ceiling at double speed, the second pass without the token
        // timing the first has already taken.
        const before = attached['myb-slow-save'] ?? 0;
        initErrorReporter();
        initErrorReporter();
        assert.equal((attached['myb-slow-save'] ?? 0) - before, 1, 'a second start attached another slow-save listener');
    });
});

describe(`at most ${MAX_ERRORS_PER_LOAD} errors a page load, then one line saying the rest were not recorded`, () => {
    test('a fault whose message changes every time cannot fill the log', () => {
        initErrorReporter();
        for (let i = 0; i < 40; i++) throwError(`row ${i} could not be drawn`);
        assert.equal(writes.length, MAX_ERRORS_PER_LOAD + 1);
        assert.equal(writes.at(-1).message, ERROR_LIMIT_MESSAGE);
        assert.ok(ERROR_LIMIT_MESSAGE.length <= 300, 'the record keeps 300 characters');
    });

    test('the held errors count towards it too', () => {
        for (let i = 0; i < 40; i++) throwError(`start-up fault ${i}`);
        initErrorReporter();
        assert.equal(writes.length, MAX_ERRORS_PER_LOAD, 'no more are held than one load may write');
    });

    test('the slow-save diagnostics are not errors and do not use it up', () => {
        initErrorReporter();
        for (let i = 0; i < MAX_ERRORS_PER_LOAD; i++) throwError(`fault ${i}`);
        listeners['myb-slow-save']({ detail: { id: 1, phase: 'done', onlineWhenSlow: true, ms: 9000, hiddenMs: 0, ok: true } });
        assert.equal(writes.length, MAX_ERRORS_PER_LOAD + 1);
        assert.match(writes.at(-1).message, /^Slow save \(diagnostic\)/);
    });
});

describe('each record says where and how the page ran (context, v28.79)', () => {
    test('an error held from start-up says so; one after the start does not', () => {
        throwError('a start-up fault');
        initErrorReporter();
        throwError('a later fault');
        const [early, later] = writes;
        assert.match(early.context, /^address: web · design: (Satin|previous) · installed: (yes|no) · caught: before sign-in$/);
        assert.match(later.context, /^address: web · design: (Satin|previous) · installed: (yes|no)$/);
        assert.ok(writes.every(w => w.context.length <= 120), 'the rule caps it at 120');
    });
});

describe('the bug report quotes the last real error, written or not (last-error.js)', () => {
    test('none, then the latest — including one held before the start', () => {
        assert.equal(lastErrorLine(), 'Last error on this page: none');
        throwError('first fault');
        throwError('second fault');
        assert.match(lastErrorLine(), /^Last error on this page: second fault \(at \d\d:\d\d\)$/);
    });

    test("the filter's noise is not quoted: it would only mislead whoever reads the email", () => {
        throwError('a real fault');
        listeners.error({ error: null, message: 'ResizeObserver loop completed with undelivered notifications.', filename: OWN });
        assert.match(lastErrorLine(), /a real fault/);
    });
});

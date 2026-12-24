// @lane unit
/**
 * calendar-first-grant.test.mjs — what the Calendar runs on its FIRST grant (calendar-first-grant.js, out of
 * calendar-app.js on 1 Dec 2026): the claim sweep and the forced set-password step for a member signed in by
 * name, and nothing for anybody else — with the notices' promise settled either way, so they never wait for ever.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-first-grant.test.mjs   (part of test:unit)
 *
 * session.js and password-force.js are mocked and RECORD what they are asked; the step's own rules are
 * password-force.test.mjs's, and the journeys e2e/auth.spec.js's.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** What the mocks were asked, in order. @type {string[]} */
const calls = [];
let sessionName = /** @type {string|null} */ ('G. Miller');
let stepDue = true;
/** Does confirming the member's Firebase session fail? */ let ensureFails = false;
/** What the step's `ready` settled to. @type {any} */ let ready = null;
/** @type {() => Promise<boolean>} */ let runStep = async () => true;

mock.module('../session.js', { namedExports: {
    getSession: () => (sessionName ? { name: sessionName } : null),
    ensureNamedSession: async (/** @type {string} */ n) => { calls.push(`ensure ${n}`); if (ensureFails) throw new Error('offline'); return true; },
    refreshClaimsIfStale: (/** @type {any} */ epoch) => { calls.push(`claims ${epoch}`); },
} });
mock.module('../password-force.js', { namedExports: {
    passwordStepMayBeDue: (/** @type {string} */ n) => { calls.push(`due? ${n}`); return stepDue; },
    initPasswordForce: async (/** @type {string} */ n, /** @type {any} */ o) => {
        calls.push(`step ${n}`);
        assert.ok(o.ready instanceof Promise, 'the step waits on the named session, handed as `ready`');
        ready = await o.ready;
        return runStep();
    },
} });

const { CONFIG } = await import('../roster-data.js');
const { createFirstGrant } = await import('../calendar-first-grant.js');

beforeEach(() => { calls.length = 0; sessionName = 'G. Miller'; stepDue = true; ensureFails = false; ready = null; runStep = async () => true; });

describe('createFirstGrant', () => {
    test('a member signed in by name: the claim sweep, then the step, and the notices wait for its answer', async () => {
        const g = createFirstGrant({ accessType: () => 'named' });
        g.onFirstGrant();
        assert.equal(await g.passwordForceSettled, true);
        assert.deepEqual(calls, [`claims ${CONFIG.CLAIM_EPOCH}`, 'due? G. Miller', 'ensure G. Miller', 'step G. Miller']);
        assert.equal(ready, true);
    });

    test('a named session that cannot be confirmed: the step is still asked, and told so, never thrown at', async () => {
        ensureFails = true;
        const g = createFirstGrant({ accessType: () => 'named' });
        g.onFirstGrant();
        assert.equal(await g.passwordForceSettled, true);
        assert.equal(ready, false);
    });

    test('not named: nothing runs, and the notices are released at once', async () => {
        for (const type of ['none', 'other']) {
            calls.length = 0;
            const g = createFirstGrant({ accessType: () => type });
            g.onFirstGrant();
            assert.equal(await g.passwordForceSettled, false);
            assert.deepEqual(calls, [], `${type}: no claim sweep and no step`);
        }
    });

    test('a step that cannot be due is not run, and no session is confirmed for it', async () => {
        stepDue = false;
        const g = createFirstGrant({ accessType: () => 'named' });
        g.onFirstGrant();
        assert.equal(await g.passwordForceSettled, false);
        assert.deepEqual(calls, [`claims ${CONFIG.CLAIM_EPOCH}`, 'due? G. Miller']);
    });

    test('a step that throws fails OPEN: the promise resolves false, never rejects', async () => {
        runStep = async () => { throw new Error('overlay failed'); };
        const warn = mock.method(console, 'warn', () => {});
        try {
            const g = createFirstGrant({ accessType: () => 'named' });
            g.onFirstGrant();
            assert.equal(await g.passwordForceSettled, false);
            assert.equal(warn.mock.callCount(), 1);
        } finally { warn.mock.restore(); }
    });

    test('until the first grant, the notices wait', async () => {
        const g = createFirstGrant({ accessType: () => 'named' });
        const raced = await Promise.race([g.passwordForceSettled.then(() => 'settled'), new Promise(r => setTimeout(() => r('waiting'), 20))]);
        assert.equal(raced, 'waiting');
    });
});

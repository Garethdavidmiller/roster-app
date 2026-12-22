// @lane hygiene
// @ts-check
/**
 * flaky-reporter.test.mjs — the decisions e2e/flaky-reporter.mjs makes at the end of a CI run.
 *
 * The reporter is the only thing that turns "passed on its retry" into a red pull request. It is
 * driven here through its real `onBegin`/`onEnd`, with a suite of fake TestCases shaped like
 * Playwright's (`outcome()`, `results[].status`, `results[].error(s)`, `titlePath()`, `location`), and
 * the environment GitHub Actions sets. What is asserted is the RESULT it hands back to Playwright,
 * because that is what decides the job's colour: `{ status: 'failed' }`, or nothing.
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import FlakyReporter, { failedOnInfrastructure } from '../e2e/flaky-reporter.mjs';

/**
 * A TestCase as far as the reporter reads one.
 * @param {string} title
 * @param {'flaky'|'expected'|'unexpected'} outcome
 * @param {string[]} failures  the message of each failed attempt, in order (a passed attempt follows)
 */
function fakeTest(title, outcome, failures = []) {
    const results = [
        ...failures.map(message => ({ status: 'failed', error: { message }, errors: [{ message }] })),
        { status: outcome === 'unexpected' ? 'failed' : 'passed', errors: [] },
    ];
    return {
        title,
        outcome: () => outcome,
        results,
        titlePath: () => ['', 'chromium', 'calendar.spec.js', title],
        location: { file: join(process.cwd(), 'e2e', 'calendar.spec.js'), line: 12, column: 1 },
    };
}

/** Runs the reporter over these tests and returns what onEnd hands Playwright, plus what it printed. */
async function run(tests) {
    const reporter = new FlakyReporter();
    reporter.onBegin(undefined, /** @type {any} */ ({ allTests: () => tests }));
    const written = [];
    const write = process.stdout.write;
    const err = console.error;
    process.stdout.write = /** @type {any} */ (chunk => { written.push(String(chunk)); return true; });
    console.error = () => {};
    try {
        return { result: await reporter.onEnd(), written };
    } finally {
        process.stdout.write = write;
        console.error = err;
    }
}

const RACE = "expect(locator).toHaveText(expected) failed\n\nLocator: getByRole('heading')";
const SOCKET = 'route.fetch: read ECONNRESET\nCall log:\n  - GET http://127.0.0.1:4001/roster-data.js';

describe('flaky-reporter', () => {
    /** @type {Record<string, string|undefined>} */
    let saved;
    let dir = '';
    beforeEach(() => {
        saved = { GITHUB_ACTIONS: process.env.GITHUB_ACTIONS, PW_FAIL_ON_FLAKY: process.env.PW_FAIL_ON_FLAKY, GITHUB_STEP_SUMMARY: process.env.GITHUB_STEP_SUMMARY };
        dir = mkdtempSync(join(tmpdir(), 'flaky-'));
        process.env.GITHUB_ACTIONS = 'true';
        process.env.GITHUB_STEP_SUMMARY = join(dir, 'summary.md');
        delete process.env.PW_FAIL_ON_FLAKY;
    });
    afterEach(() => {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k]; else process.env[k] = v;
        }
        rmSync(dir, { recursive: true, force: true });
    });

    test('a pull request fails on a test that passed only on its retry', async () => {
        process.env.PW_FAIL_ON_FLAKY = 'true';
        const { result, written } = await run([fakeTest('the month heads the grid', 'flaky', [RACE]), fakeTest('ok', 'expected')]);
        assert.deepEqual(result, { status: 'failed' });
        assert.ok(written.some(l => l.startsWith('::error ') && l.includes('the month heads the grid')),
            'the flaky test is named as an error on the checks page');
        assert.match(readFileSync(/** @type {string} */ (process.env.GITHUB_STEP_SUMMARY), 'utf8'), /this pull request's run fails/);
    });

    test('main\'s push run only warns: the same flake leaves the result alone', async () => {
        process.env.PW_FAIL_ON_FLAKY = 'false';
        const { result, written } = await run([fakeTest('the month heads the grid', 'flaky', [RACE])]);
        assert.equal(result, undefined);
        assert.ok(written.some(l => l.startsWith('::warning ')), 'still named, as a warning');
    });

    test('the local server dropping a socket is the one failure a pull request still forgives', async () => {
        process.env.PW_FAIL_ON_FLAKY = 'true';
        const { result, written } = await run([fakeTest('loads the roster', 'flaky', [SOCKET])]);
        assert.equal(result, undefined, 'ECONNRESET is the failure `retries: 1` exists for');
        assert.ok(written.some(l => l.startsWith('::warning ') && l.includes('dropped a socket')));
    });

    test('a socket reset beside a real failure is still a race', async () => {
        process.env.PW_FAIL_ON_FLAKY = 'true';
        const both = fakeTest('loads the roster', 'flaky', [SOCKET]);
        const race = fakeTest('the month heads the grid', 'flaky', [RACE]);
        const { result, written } = await run([both, race]);
        assert.deepEqual(result, { status: 'failed' });
        // EACH IS NAMED FOR WHAT IT WAS (test audit, 22 Dec 2026): only the run's result was asked, so the forgiven
        // socket reset could be marked an ERROR beside the race — sending the reader to a test with nothing to fix.
        assert.deepEqual(written.map(l => [l.split(' ')[0], /roster|month/.exec(l)?.[0]]), [['::warning', 'roster'], ['::error', 'month']]);
        // …and ONE test whose first attempt was the socket and whose second was its own failure is a race too.
        const mixed = await run([fakeTest('fails twice, differently', 'flaky', [SOCKET, RACE])]);
        assert.deepEqual(mixed.result, { status: 'failed' });
        assert.ok(mixed.written[0].startsWith('::error '), mixed.written[0]);
    });

    // Test audit, 22 Dec 2026 — three things the header promises and nothing asked.
    test('with PW_FAIL_ON_FLAKY not set at all — the deploy gate — a flake only warns', async () => {
        // e2e.yml sets it from the event name; a job that does not set it is not a pull request's. Read as
        // "anything but false", a flake found after a merge would hold back the release.
        assert.equal(process.env.PW_FAIL_ON_FLAKY, undefined, 'premise: beforeEach leaves it unset');
        const { result, written } = await run([fakeTest('the month heads the grid', 'flaky', [RACE])]);
        assert.equal(result, undefined);
        assert.ok(written.length === 1 && written[0].startsWith('::warning '), written.join(''));
    });

    test('a test title cannot write a second workflow command: line ends and % are taken out of the name', async () => {
        process.env.PW_FAIL_ON_FLAKY = 'true';
        const { written } = await run([fakeTest('reads 100%\r\n::error ::not from the reporter', 'flaky', [RACE])]);
        assert.equal(written.length, 1);
        assert.match(written[0], /^::error file=[^\n]*::\[chromium\] reads 100 {3}::error ::not from the reporter\n$/, 'one line, ending where the reporter ends it');
        assert.equal(written[0].includes('%'), false);
    });

    test('a summary page that cannot be written changes no verdict', async () => {
        process.env.PW_FAIL_ON_FLAKY = 'true';
        process.env.GITHUB_STEP_SUMMARY = dir;   // a folder: appending to it throws
        assert.deepEqual((await run([fakeTest('the month heads the grid', 'flaky', [RACE])])).result, { status: 'failed' });
        process.env.PW_FAIL_ON_FLAKY = 'false';
        assert.equal((await run([fakeTest('the month heads the grid', 'flaky', [RACE])])).result, undefined);
    });

    test('nothing flaky, nothing changed — and outside GitHub Actions it never acts', async () => {
        process.env.PW_FAIL_ON_FLAKY = 'true';
        assert.equal((await run([fakeTest('ok', 'expected'), fakeTest('broken', 'unexpected', [RACE])])).result, undefined,
            'a plain failure is already red; the reporter only judges flaky tests');
        delete process.env.GITHUB_ACTIONS;
        assert.equal((await run([fakeTest('the month heads the grid', 'flaky', [RACE])])).result, undefined);
    });
});

describe('failedOnInfrastructure', () => {
    test('every failed attempt must be the socket reset', () => {
        assert.equal(failedOnInfrastructure(/** @type {any} */ (fakeTest('a', 'flaky', [SOCKET]))), true);
        assert.equal(failedOnInfrastructure(/** @type {any} */ (fakeTest('a', 'flaky', [RACE]))), false);
        assert.equal(failedOnInfrastructure(/** @type {any} */ (fakeTest('a', 'flaky', [SOCKET, RACE]))), false);
        assert.equal(failedOnInfrastructure(/** @type {any} */ (fakeTest('a', 'expected'))), false, 'no failure, nothing to forgive');
        // An attempt that TIMED OUT is a failed attempt (test audit, 22 Dec 2026): counted only when its status read
        // "failed", a timeout beside a socket reset was forgiven as the server's doing.
        const socket = { status: 'failed', errors: [{ message: SOCKET }] };
        const timedOut = { status: 'timedOut', errors: [{ message: 'Test timeout of 30000ms exceeded.' }] };
        assert.equal(failedOnInfrastructure(/** @type {any} */ ({ results: [socket, timedOut, { status: 'passed', errors: [] }] })), false);
        assert.equal(failedOnInfrastructure(/** @type {any} */ ({ results: [socket, { status: 'skipped', errors: [] }, { status: 'passed', errors: [] }] })), true,
            'a skipped attempt is not a failure to explain');
    });

    test('an attempt that carries its one error as `error`, with no `errors` list, is read too', () => {
        const t = { results: [{ status: 'failed', error: { message: SOCKET } }, { status: 'passed' }] };
        assert.equal(failedOnInfrastructure(/** @type {any} */ (t)), true);
    });

    test('the reset can be in the stack rather than the message', () => {
        const t = { results: [{ status: 'failed', errors: [{ message: 'page.goto failed', stack: 'Error: read ECONNRESET\n    at …' }] }, { status: 'passed', errors: [] }] };
        assert.equal(failedOnInfrastructure(/** @type {any} */ (t)), true);
    });
});

// @ts-check
/**
 * flaky-reporter.mjs — names every test that passed only on its retry, and fails a pull request's run on one.
 *
 * In CI each browser test may run twice (`retries: 1`, playwright.config.mjs), and one that fails and
 * then passes leaves the run GREEN. The list reporter prints "1 flaky" at the foot of a long log and
 * nothing else does, so a test can fail half its runs for weeks unnoticed: the Trains "a redraw that
 * changes nothing writes nothing" test did, until it was fixed on 29 Nov 2026. The config's own note on
 * the retry says the trade it accepts is that "nobody is forced to look".
 *
 * WHAT IT DOES, in GitHub Actions only (locally there is no retry, so nothing is ever flaky):
 *   · names each test whose outcome was `flaky` as a GitHub warning, beside the file and line;
 *   · lists them on the run's summary page (`GITHUB_STEP_SUMMARY`), one list per job;
 *   · ON A PULL REQUEST (`PW_FAIL_ON_FLAKY=true`, set by e2e.yml from the event name) it FAILS the run
 *     when any of them failed for a reason of its own (18 Dec 2026). Until then a flake was caught only
 *     by somebody reading the job logs before merging, which nothing guaranteed. A pull request is
 *     where a race can still be fixed before it ships; one that fails twice later blocks a release.
 *
 * WHAT STILL PASSES: the ONE failure the retry was written for — the local static server dropping a
 * socket under load (`route.fetch: read ECONNRESET`, 9 Sep 2026; playwright.config.mjs says why
 * nothing in a test can avoid it). It is named, as before, and changes no result. Anything else that
 * failed once and passed once is a race in the app or the test, and the pull request waits for it.
 *
 * NEVER ON MAIN'S PUSH RUN. That run, and the Hosting deploy's own gate, keep the warn-only behaviour:
 * a flake found after a merge must not hold back a release the pull request already proved.
 *
 * Added to the reporter list of every config that retries in CI: playwright.config.mjs (the smoke
 * job and the deploy gate), playwright.webkit.mjs (inherits it) and e2e/playwright.signed-in.mjs.
 * Its decisions are unit-tested in test/flaky-reporter.test.mjs.
 */

import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';

/** @typedef {import('@playwright/test/reporter').Reporter} Reporter */
/** @typedef {import('@playwright/test/reporter').Suite} Suite */
/** @typedef {import('@playwright/test/reporter').TestCase} TestCase */

/** The local webServer dropping a socket: the failure `retries: 1` exists for (playwright.config.mjs). */
export const INFRA_FAILURE = /\bECONNRESET\b/;

/**
 * True when a flaky test's failed attempt was the local server dropping its socket, not the test.
 * Every failed attempt must say so: one ECONNRESET beside a real assertion failure is still a race.
 * @param {TestCase} t
 * @returns {boolean}
 */
export function failedOnInfrastructure(t) {
    const failed = t.results.filter(r => r.status !== 'passed' && r.status !== 'skipped');
    return failed.length > 0 && failed.every(r => {
        const messages = (r.errors?.length ? r.errors : [r.error]).map(e => `${e?.message ?? ''}\n${e?.stack ?? ''}`);
        return messages.some(m => INFRA_FAILURE.test(m));
    });
}

/** @implements {Reporter} */
export default class FlakyReporter {
    constructor() {
        /** @type {Suite|null} */
        this.suite = null;
    }

    /** @param {unknown} _config @param {Suite} suite */
    onBegin(_config, suite) { this.suite = suite; }

    /** @returns {Promise<{ status?: 'failed' } | undefined>} */
    async onEnd() {
        if (!process.env.GITHUB_ACTIONS || !this.suite) return undefined;
        const flaky = this.suite.allTests().filter(t => t.outcome() === 'flaky');
        if (!flaky.length) return undefined;
        const lines = flaky.map(t => {
            const file = relative(process.cwd(), t.location.file);
            // titlePath() is [root, project, file, ...describe blocks, title]: the browser, then the test.
            const [, project, , ...titles] = t.titlePath();
            const name = `[${project}] ${titles.join(' › ')}`;
            return { file, line: t.location.line, name, infra: failedOnInfrastructure(t) };
        });
        const blocking = process.env.PW_FAIL_ON_FLAKY === 'true' ? lines.filter(l => !l.infra) : [];
        // A workflow command on stdout: GitHub turns each into a warning (or an error) on the checks page.
        for (const { file, line, name, infra } of lines) {
            const level = blocking.some(b => b.name === name) ? 'error' : 'warning';
            const title = infra ? 'Passed only on a retry (the local server dropped a socket)' : 'Passed only on a retry';
            process.stdout.write(`::${level} file=${file},line=${line},title=${title}::${name.replace(/[\r\n%]/g, ' ')}\n`);
        }
        const summary = process.env.GITHUB_STEP_SUMMARY;
        if (summary) {
            try {
                appendFileSync(summary, [
                    `### ${flaky.length} ${flaky.length === 1 ? 'test' : 'tests'} passed only on a retry`,
                    '',
                    blocking.length
                        ? 'Each failed once first, so this pull request\'s run fails: fix the race before it merges.'
                        : 'Green, but each failed once first. Fix the race before it fails twice.',
                    '',
                    ...lines.map(({ file, line, name, infra }) => `- \`${file}:${line}\` ${name}${infra ? ' — the local server dropped a socket' : ''}`),
                    '',
                ].join('\n'));
            } catch (err) {
                console.error('[flaky-reporter] the run summary was not written:', /** @type {any} */ (err)?.message);
            }
        }
        if (!blocking.length) return undefined;
        console.error(`[flaky-reporter] ${blocking.length} ${blocking.length === 1 ? 'test' : 'tests'} passed only on a retry — failing this pull request's run.`);
        return { status: 'failed' };
    }
}

// @ts-check
/**
 * flaky-reporter.mjs — names every test that passed only on its retry, where somebody will see it.
 *
 * In CI each browser test may run twice (`retries: 1`, playwright.config.mjs), and one that fails and
 * then passes leaves the run GREEN. The list reporter prints "1 flaky" at the foot of a long log and
 * nothing else does, so a test can fail half its runs for weeks unnoticed: the Trains "a redraw that
 * changes nothing writes nothing" test did, until it was fixed on 29 Nov 2026. The config's own note on
 * the retry says the trade it accepts is that "nobody is forced to look".
 *
 * This makes the look cost nothing. At the end of a run it names each test whose outcome was `flaky`:
 *   · as a GitHub warning, which shows on the pull request's checks beside the file and line;
 *   · as a short list on the run's summary page (`GITHUB_STEP_SUMMARY`), one per job, so a shard's
 *     flake is on the page every job's result is read from.
 * It changes no result: a flaky test still passes the gate, as the retry intends. Outside GitHub
 * Actions it does nothing, and locally there is no retry, so nothing is ever flaky there.
 *
 * Added to the reporter list of every config that retries in CI: playwright.config.mjs (the smoke
 * job and the deploy gate), playwright.webkit.mjs (inherits it) and e2e/playwright.signed-in.mjs.
 */

import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';

/** @typedef {import('@playwright/test/reporter').Reporter} Reporter */
/** @typedef {import('@playwright/test/reporter').Suite} Suite */

/** @implements {Reporter} */
export default class FlakyReporter {
    constructor() {
        /** @type {Suite|null} */
        this.suite = null;
    }

    /** @param {unknown} _config @param {Suite} suite */
    onBegin(_config, suite) { this.suite = suite; }

    onEnd() {
        if (!process.env.GITHUB_ACTIONS || !this.suite) return;
        const flaky = this.suite.allTests().filter(t => t.outcome() === 'flaky');
        if (!flaky.length) return;
        const lines = flaky.map(t => {
            const file = relative(process.cwd(), t.location.file);
            // titlePath() is [root, project, file, ...describe blocks, title]: the browser, then the test.
            const [, project, , ...titles] = t.titlePath();
            const name = `[${project}] ${titles.join(' › ')}`;
            return { file, line: t.location.line, name };
        });
        // A workflow command on stdout: GitHub turns each into a warning on the checks page.
        for (const { file, line, name } of lines) {
            process.stdout.write(`::warning file=${file},line=${line},title=Passed only on a retry::${name.replace(/[\r\n%]/g, ' ')}\n`);
        }
        const summary = process.env.GITHUB_STEP_SUMMARY;
        if (!summary) return;
        try {
            appendFileSync(summary, [
                `### ${flaky.length} ${flaky.length === 1 ? 'test' : 'tests'} passed only on a retry`,
                '',
                'Green, but each failed once first. Fix the race before it fails twice.',
                '',
                ...lines.map(({ file, line, name }) => `- \`${file}:${line}\` ${name}`),
                '',
            ].join('\n'));
        } catch (err) {
            console.error('[flaky-reporter] the run summary was not written:', /** @type {any} */ (err)?.message);
        }
    }
}

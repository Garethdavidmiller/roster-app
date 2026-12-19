// @ts-check
/**
 * ci-shards.mjs — THE ONE TABLE of how CI cuts each Playwright project into shards, and which workflow runs it.
 *
 * Every browser lane runs as a matrix of `{ project, shard, shards, weights }` jobs, and the same lists were
 * written out by hand in e2e.yml (smoke, webkit), deploy-hosting.yml (smoke), paused-nightly.yml and
 * webkit-nightly.yml — with about twenty workflow-hygiene tests holding them to the configs and to each other:
 * a project or one shard of one left out stops running with every job green, and the PR lane and the release
 * gate must cut the suite in the same places. Since 18 Dec 2026 `npm run generate:copies` writes every list from
 * this table and the configs' own projects (scripts/generate-copies.mjs → ci-shards), so none of that can drift.
 *
 * WEIGHTS: Playwright cuts a project into shards of equal COUNT, in file order, and the heavy files sit together,
 * so one shard ran twice as long as its siblings. Each weight list is read as PWTEST_SHARD_WEIGHTS to place the
 * cuts by measured time — one weight per shard, so the number of shards IS the list's length. The measurements
 * are in e2e.yml's smoke and webkit jobs' comments. Re-measure there, then change the figures here.
 *
 * WHERE A PROJECT RUNS is `laneFor` below, a decision with an owner behind each branch — not a figure to tune.
 */

/** Each project's shard weights. A project the configs define with no entry here fails the generator, and so does
 *  an entry the configs no longer define. @type {Readonly<Record<string, readonly number[]>>} */
export const SHARD_WEIGHTS = Object.freeze({
    // playwright.config.mjs — the deploy gate's engine
    'chromium':             [609, 619, 681],
    'mobile-chrome':        [918, 991],
    'chromium-paused':      [1],
    'mobile-chrome-paused': [1],
    // playwright.webkit.mjs
    'mobile-safari':        [166, 402, 399, 134, 280, 317],
    'mobile-safari-links':  [127, 84],
    'webkit':               [290, 316, 365, 305, 423],
    'webkit-links':         [127, 84],
});

/**
 * The workflow job that runs a project, decided ONCE:
 *   · Chromium (playwright.config.mjs) runs on every push AND in the deploy gate, the same list in both, so a PR
 *     cannot pass a shard the release never runs — but the `-paused` projects, the Link Designer's specs, which
 *     run nightly while that page is switched off (owner, 4 Dec 2026);
 *   · the iPhone (`mobile-safari*`) runs on every push, because staff use it (owner, 29 Nov 2026) — but its Link
 *     Designer project, nightly while that page is paused;
 *   · desktop Safari (`webkit*`) runs nightly (owner, 29 Nov 2026).
 * @param {string} project @param {{ engine: 'chromium'|'webkit', linkDesignerPaused: boolean }} a
 * @returns {'smoke'|'paused-nightly'|'webkit-push'|'webkit-nightly'}
 */
export function laneFor(project, { engine, linkDesignerPaused }) {
    if (engine === 'chromium') return project.endsWith('-paused') ? 'paused-nightly' : 'smoke';
    if (!project.startsWith('mobile-safari')) return 'webkit-nightly';
    return project === 'mobile-safari-links' && linkDesignerPaused ? 'webkit-nightly' : 'webkit-push';
}

/** The jobs each lane is written into: `file` and the job whose `include:` list is generated. */
export const LANE_JOBS = Object.freeze({
    'smoke':          [{ file: '.github/workflows/e2e.yml', job: 'smoke' }, { file: '.github/workflows/deploy-hosting.yml', job: 'smoke' }],
    'paused-nightly': [{ file: '.github/workflows/paused-nightly.yml', job: 'smoke' }],
    'webkit-push':    [{ file: '.github/workflows/e2e.yml', job: 'webkit' }],
    'webkit-nightly': [{ file: '.github/workflows/webkit-nightly.yml', job: 'webkit' }],
});

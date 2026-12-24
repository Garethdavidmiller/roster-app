// @ts-check
// @lane hygiene
/**
 * hosting-ignore-parity.test.mjs — TOOLING IS NOT PART OF THE SERVED APP, and the pattern
 * everybody assumed enforced that did not.
 *
 * ── THE MEASUREMENT (8 Sep 2026) ────────────────────────────────────────────────────────────────
 *
 * `firebase.json`'s ignore list has carried `**\/.*` since the beginning, and it reads like "no
 * dot-files or dot-directories". It is half that. A glob `*` does not cross a `/`, so the pattern
 * matches the dot-ENTRY and never the contents beneath it. Fetched from the live site:
 *
 *     .nojekyll                             404   ← dot-FILE, correctly excluded
 *     .claude/rules/paycalc.md              404   ← but only because of `**\/*.md`
 *     .claude/settings.json                 200   ← SERVED
 *     .claude/hooks/session-start.sh        200   ← SERVED
 *     .github/workflows/deploy-hosting.yml  200   ← SERVED
 *
 * Nothing secret was exposed: the repository is public, and the A2 migration to Workload Identity
 * Federation left no key in the workflows to leak. What was wrong is intent — files nobody meant to
 * publish were being served from the staff app's own domain, which is where a reader assumes
 * everything is deliberate. The two directories are now listed EXPLICITLY.
 *
 * ── WHY EXPLICIT PATHS AND NOT A CLEVERER GLOB ──────────────────────────────────────────────────
 *
 * A dot-directory pattern (`**\/.*\/**` and friends) would generalise, and generalising is exactly
 * what failed here. `**\/.*` was itself the clever pattern, believed for years, wrong the whole
 * time, and believed BECAUSE it looked like it covered the case. An explicit path is one this
 * repository can state with certainty and this test can check by name. The accepted cost is that a
 * future dot-directory needs its own line — and the failing assertion below is what will say so.
 *
 * ── WHAT THIS TEST CANNOT DO ────────────────────────────────────────────────────────────────────
 *
 * It reads the CONFIG, not the deployed bundle, so it proves the entry is present and not that
 * Firebase honoured it — the same limitation `csp-hygiene.test.mjs` has against the real header,
 * and the reason `npm run test:csp` exists beside it. There is no emulator equivalent for the
 * ignore list; the live-URL check above is the only proof, and it is a manual one.
 *
 * And it governs ONE of the app's two origins. The GitHub Pages mirror has no ignore list. Built
 * from the branch, it served the whole committed tree — measured the same day,
 * `.claude/settings.json` returned 200 there. Since 10 Nov 2026 it is published by
 * `deploy-mirror.yml`, whose artifact step (`actions/upload-pages-artifact`) leaves out every
 * dot-file and dot-directory, so `.claude` and `.github` are off the mirror too. Everything else in
 * the tree is still served there, `docs/` and the test files included, and if Pages is ever set back
 * to building from the branch, the dot-directories return with it. That is the standing limitation
 * already recorded for the payslip fixture (.claude/rules/paycalc.md → Example payslips) — which is why
 * that file left the repository altogether at v23.71 rather than relying on this list:
 * the exclusion list expresses a decision for Firebase Hosting and cannot express it for the
 * mirror. It goes when the mirror does.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostingSkips, ALWAYS_DEPLOYS, appFiles } from '../scripts/generate-copies.mjs';
import { repoFiles } from '../scripts/repo-files.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const hostingIgnore = JSON.parse(readFileSync(new URL('./firebase.json', REPO_ROOT_URL), 'utf8'))
    .hosting.ignore;

/**
 * Directories that hold tooling and can never hold anything the app serves.
 *
 * `docs` joined on 9 Sep 2026 (external review). The estate's documentation was already 404 on
 * Hosting, but only because of the blanket `**\/*.md` rule — which says nothing about the 25
 * non-markdown files `docs/proposals/` (later `docs/links-24/`, removed 7 Nov 2026) had acquired: the December proposal `.json` designs, their
 * paste-ready `.txt` imports, and `tooling/*.mjs` with its `results/*.json`. Those were eligible to
 * be served from the staff domain.
 *
 * Nothing there is secret — the repository is public and the mirror serves them regardless, which
 * is the standing limitation this file's header already describes. The point is the same one the
 * `.claude`/`.github` entries were added for: an annealer's inputs and results are not part of the
 * staff application, and the app's own domain should not offer them. A file-EXTENSION rule is not
 * a directory rule, and the gap between the two is exactly where these landed.
 */
const TOOLING_DIRS = ['.claude', '.github', 'docs'];

test('tooling directories are excluded from the deployed bundle', () => {
    for (const dir of TOOLING_DIRS) {
        assert.ok(
            hostingIgnore.includes(`${dir}/**`),
            `firebase.json's hosting.ignore must list "${dir}/**".\n\n` +
            `\`**/.*\` does NOT cover it: a glob \`*\` does not cross a "/", so that pattern excludes\n` +
            `the "${dir}" entry itself and serves everything beneath it. Measured on the live site\n` +
            `8 Sep 2026 — .claude/settings.json and .github/workflows/*.yml both returned 200.`,
        );
    }
});

test('the dot-file pattern is still there, or the explicit paths are load-bearing alone', () => {
    // `**/.*` is not redundant — it is what keeps `.nojekyll` (measured 404) and any other
    // root dot-FILE out. The explicit directory entries above sit alongside it, not instead of it.
    assert.ok(
        hostingIgnore.includes('**/.*'),
        'the `**/.*` dot-file exclusion was removed; root dot-files like .nojekyll would be served',
    );
});

// THE OTHER DIRECTION, and the one that took the site down (June 2026): a `**/*.mjs` meant for the runner configs also
// dropped purify.es.mjs, a module the Calendar imports, and every fresh visitor met a splash that never cleared while
// installed phones carried on from their cache.
test('no ignore pattern leaves out a file the app loads', () => {
    const read = (/** @type {string} */ p) => readFileSync(new URL(p, REPO_ROOT_URL), 'utf8');
    // The pages, their stylesheets and every module they can load; the worker and the rest of the root's own assets; and
    // the folders fetched at run time.
    const loaded = [...new Set([...appFiles(read), ...repoFiles(fileURLToPath(REPO_ROOT_URL)).filter(f =>
        /^(?:pdfjs|newlink-pack|fonts|images)\//.test(f) || /^(?!playwright|eslint\.config)[^/]+\.(?:js|mjs|css|html|png|txt)$/.test(f) || f === 'manifest.json')])]
        .filter(f => !f.endsWith('.md'));
    assert.ok(loaded.length > 300 && loaded.includes('purify.es.mjs') && loaded.some(f => f.startsWith('pdfjs/')), `only ${loaded.length} files read — the scan is wrong`);
    const dropped = loaded.flatMap(f => hostingIgnore.filter((/** @type {string} */ g) => matchesGlob(f, g)).map((/** @type {string} */ g) => `${f} (by "${g}")`));
    assert.deepEqual(dropped, [], `firebase.json's hosting.ignore would leave these out of the live site:\n  ${dropped.join('\n  ')}`);
});

const deployWorkflow = readFileSync(new URL('./.github/workflows/deploy-hosting.yml', REPO_ROOT_URL), 'utf8');

// ── WHAT A CHANGE ALONE DOES NOT DEPLOY IS WRITTEN FROM THIS LIST (18 Dec 2026) ─────────────────────
// deploy-hosting.yml's `paths-ignore` was a hand-kept copy of this list, held to it here in both directions —
// a missing entry cost a no-op deploy that QUEUED in front of the next real one (#1625, 23 Oct 2026); a wrong one
// cost a release, a served file's change merged and never deployed. `npm run generate:copies` now writes it
// (`hostingSkips`, scripts/generate-copies.mjs) and generated-copies.test.mjs holds it current, so the two cannot
// disagree. What is left to check is the RULE the generator applies — on a list built to break it.
test('the deploy skips exactly the ignore entries GitHub reads as Firebase does, and never firebase.json', () => {
    assert.deepEqual(hostingSkips(['firebase.json', '**/.*', '.git/**', '**/gha-creds-*.json', '**/node_modules/**',
        'docs/**', 'package.json', '**/*.md', '**/*.test.mjs', 'storage.rules']),
    ['.git/**', 'docs/**', 'package.json', '**/*.md', '**/*.test.mjs', 'storage.rules'],
    'a pattern GitHub may read differently (`**/.*` could match every dotted name, index.html among them), or the hosting config itself, reached the skip list');
    assert.ok(hostingIgnore.includes(ALWAYS_DEPLOYS), 'firebase.json has left hosting.ignore — re-read hostingSkips\'s exceptions');
    assert.match(deployWorkflow, /^ {6}# GENERATED by npm run generate:copies from firebase\.json's hosting\.ignore/m,
        'deploy-hosting.yml\'s paths-ignore is no longer the generated list');
});

// ── THE DEPLOY FOLDER IS NOT THE APP (10 Nov 2026) ───────────────────────────────────────────
//
// Hosting's public directory is the repository root, so a deploy uploads whatever the RUNNER's
// folder holds that the ignore list does not name — and the runner's folder holds two things the
// repository does not. Measured on the live site on 10 Nov 2026, after the v25.63 release:
//
//     /.git/HEAD                       200   ← the deploy's own checkout (27–30 files, the whole tree)
//     /gha-creds-<random>.json         200   ← the Google sign-in step's credentials file
//
// The second is the serious one. google-github-actions/auth writes that file INTO THE WORKSPACE (by
// design, so container steps can read it) and the run log prints its name. It holds the address for
// acting as the deploy account and the bearer token that asks GitHub for this run's identity; the
// token is good for fifty minutes from the start of the job. Published, it is a handle on the
// account that can replace the rules, the functions and the site. The action's own documentation
// says to keep `gha-creds-*.json` out of every artefact a job produces.
//
// `**/.*` covered neither: it hides a dot-FILE, not what lies beneath a dot-directory (the gap the
// `.claude/**` and `.github/**` entries above were added for), and the credentials file has no dot.
//
// Two locks, because the first is a list and a list is only as good as its last edit:
//   1. the two entries below, in hosting.ignore;
//   2. scripts/hosting-upload-check.mjs, run by the deploy between the sign-in and the upload, which
//      asks firebase-tools' own lister what is about to go and refuses anything git does not track.
const DEPLOY_FOLDER_ONLY = ['.git/**', '**/gha-creds-*.json'];

test('the deploy checkout and the sign-in file are left out of the bundle', () => {
    for (const entry of DEPLOY_FOLDER_ONLY) {
        assert.ok(hostingIgnore.includes(entry),
            `firebase.json's hosting.ignore must list "${entry}".\n\n` +
            'Without it every Hosting deploy publishes that path on the staff site. For the sign-in\n' +
            'file that means a credential for the deploy account, under a name the public run log prints.');
    }
});

test('the deploy checks its upload list after signing in and before uploading', () => {
    const signIn = deployWorkflow.indexOf('uses: google-github-actions/auth@');
    const check  = deployWorkflow.indexOf('run: node scripts/hosting-upload-check.mjs');
    const deploy = deployWorkflow.indexOf('run: npx firebase deploy --only hosting');
    assert.ok(signIn !== -1 && deploy !== -1,
        'could not find the sign-in step or the deploy step in deploy-hosting.yml — this guard has stopped reading the workflow');
    assert.ok(check !== -1,
        'deploy-hosting.yml no longer runs scripts/hosting-upload-check.mjs. It is what stops a file a tool\n' +
        'dropped beside the app — a credential, a debug log — from being published with it.');
    assert.ok(signIn < check && check < deploy,
        'the upload check must run BETWEEN the sign-in and the deploy: before the sign-in the credentials\n' +
        'file does not exist yet, so a pass would prove nothing about it; after the deploy it is too late.');
});

test('the upload check names exactly the files git does not track', async () => {
    const { strayUploads, MIN_EXPECTED_FILES } = await import('../scripts/hosting-upload-check.mjs');
    const tracked = new Set(['index.html', 'calendar-app.js', 'icons/icon-192.png']);
    assert.deepEqual(
        strayUploads(['index.html', '.git/HEAD', 'calendar-app.js', 'gha-creds-0123456789abcdef.json', 'icons/icon-192.png', 'firestore-debug.log'], tracked),
        ['.git/HEAD', 'gha-creds-0123456789abcdef.json', 'firestore-debug.log'],
        'every upload path git does not track is a stray, whatever it is called — the check is not a list of names');
    assert.deepEqual(strayUploads(['index.html', 'calendar-app.js'], tracked), [], 'a bundle of committed files has no strays');
    assert.ok(MIN_EXPECTED_FILES >= 50, 'the "listing has stopped working" floor must stay well above an empty answer');
});
